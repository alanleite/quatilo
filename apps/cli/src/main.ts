// The `quatilo` command (specs/007-studio/contracts/cli.md), run from the
// repository with `bun run quatilo`.

import { mkdir, realpath, symlink, writeFile } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import {
  isReleasePlatform,
  type Platform,
  readRelease,
} from "@quatilo/release-schema";
import { runningVersion } from "./adapters/build-version.ts";
import { createCandidateValidator } from "./adapters/candidate-validation.ts";
import { docker } from "./adapters/docker.ts";
import { files } from "./adapters/files.ts";
import { createGithubReleaseSource } from "./adapters/github-release-source.ts";
import { httpProbe } from "./adapters/http-probe.ts";
import { createInstallation } from "./adapters/installation.ts";
import { installationDatabase } from "./adapters/installation-database.ts";
import {
  readInstallationSettings,
  readInstallationView,
  updateLogRotation,
  updateReleaseChannel,
  updateReleaseRepository,
  writeInstallationSettings,
} from "./adapters/installation-settings.ts";
import { logFilesOnDisk } from "./adapters/log-files.ts";
import { createMachine } from "./adapters/machine.ts";
import { privateRoot, syncDirectory } from "./adapters/private-root.ts";
import { processes } from "./adapters/processes.ts";
import { randomness } from "./adapters/randomness.ts";
import {
  definitionPath,
  ensureLogRotationDefinition,
  loadLogRotation,
  registerLogRotation,
  registerServices,
  removeServiceDefinition,
  serviceEntry,
  verifyRotationDefinition,
} from "./adapters/register-services.ts";
import { createLocalReleaseSource } from "./adapters/release-source.ts";
import { createReleaseStager } from "./adapters/release-stager.ts";
import { createReleaseVerifier } from "./adapters/release-verifier.ts";
import { createRunnerConfiguration } from "./adapters/runner-configuration.ts";
import { createRunnerControl } from "./adapters/runner-control.ts";
import {
  createDefinitionVerifier,
  serviceDefinitionPaths,
} from "./adapters/service-definitions.ts";
import {
  createSupervisor,
  type SupervisorCommand,
} from "./adapters/supervisor.ts";
import {
  createVersionIdentity,
  readInstalledVersion,
  readReleaseFile,
} from "./adapters/version-identity.ts";
import {
  buildTemplateAsset,
  readTemplate,
} from "./adapters/workspace-template.ts";
import { accountCommand } from "./app/accounts.ts";
import { configureRunner } from "./app/configure.ts";
import { configureService } from "./app/configure-service.ts";
import { doctor } from "./app/doctor.ts";
import { holdRunner } from "./app/hold-runner.ts";
import { adoptPasswordFile } from "./app/password-file.ts";
import {
  ensureLogRotation,
  logs,
  rotateLogs,
  status,
  uninstall,
  unitOf,
} from "./app/lifecycle.ts";
import { init } from "./app/init.ts";
import { prepareSessionImage } from "./app/session-image.ts";
import { type UpInput, up } from "./app/up.ts";
import { upgrade } from "./app/upgrade.ts";
import {
  type Command,
  defaults,
  folders,
  isArgumentsRefused,
  parseCommand,
  shellWord,
} from "./domain/command.ts";
import { installImageRefusal } from "./domain/doctor.ts";
import {
  healthChecks,
  healthUrl,
  type InstallationSettings,
  managedUnits,
  type OptionalProgram,
  type ServiceAddress,
  type ServiceCommand,
  serviceHosts,
  serviceOn,
} from "./domain/installation-settings.ts";
import {
  containerName,
  databaseUrl,
  postgresPasswordFile,
  sessionImage,
} from "./domain/state.ts";
import {
  type Channel,
  upgradeSelection,
  versionLine,
} from "./domain/version.ts";
import type {
  Installation,
  ReleaseSource,
  ReleaseVerifier,
  RunnerControl,
} from "./ports.ts";

declare const QUATILO_BUNDLED: boolean | undefined;
declare const QUATILO_RELEASE_REPOSITORY: string | undefined;
declare const QUATILO_PRIVATE_RELEASE: boolean | undefined;
const bundled = typeof QUATILO_BUNDLED !== "undefined" && QUATILO_BUNDLED;
const repository = bundled
  ? dirname(process.execPath)
  : resolve(import.meta.dir, "../../..");
const report = (line: string) => console.error(line);
const defaultReleaseRepository =
  typeof QUATILO_RELEASE_REPOSITORY === "string"
    ? QUATILO_RELEASE_REPOSITORY
    : "alanleite/quatilo";
const requiresLocalAttestation = (repository: string) =>
  typeof QUATILO_PRIVATE_RELEASE === "undefined" ||
  !QUATILO_PRIVATE_RELEASE ||
  repository.toLowerCase() !== defaultReleaseRepository.toLowerCase();
const hostPlatform = `${process.platform}-${process.arch}`;
const nativePlatform = isReleasePlatform(hostPlatform) ? hostPlatform : null;

type ManagedOverrides = Readonly<{
  platform?: Platform;
  source?: ReleaseSource;
  verifier?: ReleaseVerifier;
  control?: RunnerControl;
  command?: SupervisorCommand;
  probe?: () => Promise<boolean>;
  report?: (line: string) => void;
  wait?: (rollback: boolean) => Promise<boolean>;
  waitForHealth?: () => Promise<boolean>;
  database?: Pick<Installation, "migrate" | "databaseMatches">;
  /** Loads a log rotation agent with launchd; tests replace it. */
  loadRotation?: (settings: InstallationSettings) => Promise<boolean>;
  /** Removes a service's definition from the service manager; tests replace it. */
  removeDefinition?: typeof removeServiceDefinition;
}>;

function supervision(
  root: string,
  settings: InstallationSettings,
  overrides: ManagedOverrides,
  fresh = false,
  runnerOnly = false,
  removing = false,
) {
  const components = settings.services.map((service) => ({
    program: service.program,
    unit: unitOf(service),
  }));
  const definitionPaths = () =>
    serviceDefinitionPaths({
      manager: settings.manager,
      components,
      command: overrides.command,
    });
  const verifyArgs = createDefinitionVerifier({
    manager: settings.manager,
    installation: root,
    components,
    workspace: settings.workspace,
    runnerConfig: settings.runnerConfig,
    studioUrl: settings.studioUrl,
    runnerControl: settings.runnerControl,
    command: overrides.command,
  });
  const verifyDefinitions = async (
    serviceArgs?: NonNullable<Parameters<typeof verifyArgs>[0]>,
  ) => {
    const definitions = await definitionPaths();
    if (!definitions || definitions.length !== components.length) return false;
    const expected = settings.services
      .map((entry) => entry.definitionDigest)
      .sort();
    const actual = await Promise.all(
      definitions.map(async (path) =>
        new Bun.CryptoHasher("sha256")
          .update(await Bun.file(path).bytes())
          .digest("hex"),
      ),
    );
    return (
      JSON.stringify(actual.sort()) === JSON.stringify(expected) &&
      (await verifyRotationDefinition(root, settings)) &&
      (removing || (await verifyArgs(serviceArgs)))
    );
  };
  const probe =
    overrides.probe ??
    (async () => {
      for (const { address, unauthorized } of healthChecks(settings)) {
        const code = await httpProbe.status(address);
        if (
          code === null ||
          !(unauthorized ? code === 401 : code >= 200 && code < 300)
        )
          return false;
      }
      return true;
    });
  const runner = components.find((entry) => entry.program === "runner");
  const supervisor = createSupervisor({
    manager: settings.manager,
    domain: settings.domain,
    ...(runner && settings.runnerControl
      ? { runner: { unit: runner.unit, control: settings.runnerControl } }
      : {}),
    services: runnerOnly
      ? []
      : managedUnits(settings).map((service) => ({
          name: service.unit,
          ...(service.definition ? { definition: service.definition } : {}),
        })),
    maintenance: settings.logRotation && unitOf(settings.logRotation),
    definitionPath: (unit) => definitionPath(settings.manager, unit.name),
    control: overrides.control ?? createRunnerControl(),
    holdRunner,
    report: overrides.report ?? report,
    probe: runnerOnly ? async () => true : probe,
    verifyDefinitions,
    command: overrides.command,
    wait: overrides.wait,
    waitForHealth: overrides.waitForHealth,
    fresh,
    persistent: !runnerOnly,
  });
  return { components, definitionPaths, verifyDefinitions, supervisor };
}

async function managedLifecycle(
  command: Extract<
    Command,
    { command: "status" | "logs" | "rotate-logs" | "uninstall" }
  >,
  data: string,
  overrides: ManagedOverrides,
): Promise<number> {
  const root = await privateRoot(data);
  const platform = overrides.platform ?? nativePlatform;
  const manager = platform === "darwin-arm64" ? "launchd" : "systemd";
  const readSettings = async () => {
    const settings = root && (await readInstallationSettings(root));
    return settings && settings.manager === manager ? settings : null;
  };
  const settings = await readSettings();
  const reportLine = overrides.report ?? report;
  if (!root || !settings || !platform) {
    reportLine(
      "No readable installation for this service manager; check --data",
    );
    return command.command === "status" ? 1 : 2;
  }
  if (command.command === "logs")
    return logs(
      { files, processes, report: reportLine },
      { data: root, settings },
      command,
    );
  if (command.command === "rotate-logs") {
    if (manager !== "launchd" || !settings.logRotation) {
      reportLine("This installation has no log rotation agent");
      return 2;
    }
    return rotateLogs(
      { files, readSettings, logs: logFilesOnDisk, report: reportLine },
      root,
    );
  }
  const readState = async (settings: InstallationSettings) => {
    const state = await files.readState(root);
    return state?.workspace === settings.workspace &&
      state.credentials === settings.credentials
      ? state
      : null;
  };
  const control = overrides.control ?? createRunnerControl();
  const safeRunner = async (settings: InstallationSettings) => {
    if (!settings.runnerControl) return false;
    const parent = await privateRoot(dirname(settings.runnerControl));
    return parent !== null && (await files.inside(parent, root));
  };
  if (command.command === "uninstall")
    return uninstall(
      {
        docker,
        files,
        report: reportLine,
        load: async () => {
          const settings = await readSettings();
          const state = settings && (await readState(settings));
          if (
            !settings ||
            !state ||
            (settings.runnerControl && !(await safeRunner(settings)))
          )
            return null;
          return {
            settings,
            state,
            supervisor: supervision(
              root,
              settings,
              { ...overrides, control },
              false,
              false,
              true,
            ).supervisor,
            runnerPid: async () =>
              settings.runnerControl
                ? control.pid(settings.runnerControl)
                : null,
            fenceToken: new Bun.CryptoHasher("sha256")
              .update(`uninstall:${state.id}:${state.passwords.superuser}`)
              .digest("hex"),
          };
        },
      },
      root,
    );
  const state = await readState(settings);
  if (!state) {
    reportLine("Installation state is missing or does not match its services");
    return 1;
  }
  return status(
    {
      docker,
      manager: supervision(root, settings, overrides).supervisor,
      files,
      http: httpProbe,
      runner: (await safeRunner(settings)) ? control : null,
      version: () => readInstalledVersion(root),
      cli: runningVersion(),
      print: overrides.report ?? ((line) => console.log(line)),
    },
    { data: root, settings, state },
  );
}

async function managedConfigure(
  data: string,
  options: Readonly<{
    previewHost?: string;
    releaseRepository?: string;
    service?: Readonly<{
      program: OptionalProgram;
      state: "on" | "off";
      host?: string;
      port?: number;
    }>;
  }>,
  overrides: ManagedOverrides = {},
): Promise<number> {
  const root = await privateRoot(data);
  const platform = overrides.platform ?? nativePlatform;
  const say = overrides.report ?? report;
  if (!root || !platform) {
    say("Configure requires a private bundle installation");
    return 2;
  }
  const lock = await files.lockUpgrade(root);
  if (lock.kind !== "locked") {
    say(`installation lock is ${lock.kind}`);
    return 1;
  }
  try {
    const settings = await readInstallationSettings(root);
    if (
      !settings ||
      settings.manager !== (platform === "darwin-arm64" ? "launchd" : "systemd")
    ) {
      say("Configure requires a bundle installation with valid settings");
      return 2;
    }
    const journal = await files.readJournal(root);
    if (
      journal.kind === "invalid" ||
      (journal.kind === "journal" &&
        !["healthy", "restored"].includes(journal.value.phase))
    ) {
      say(
        "Complete the installation upgrade or recovery before configuring the installation",
      );
      return 1;
    }
    const state = await files.readState(root);
    if (
      !state ||
      state.workspace !== settings.workspace ||
      state.credentials !== settings.credentials ||
      (await files.inside(root, settings.workspace)) ||
      (await files.inside(root, settings.credentials))
    ) {
      say("Installation state or directories do not match its services");
      return 2;
    }
    const saveReleaseRepository = async (repository: string) => {
      await updateReleaseRepository(root, settings, repository);
      say(`Release repository: ${repository}`);
      return 0;
    };
    if (
      options.releaseRepository !== undefined &&
      options.previewHost === undefined
    )
      return await saveReleaseRepository(options.releaseRepository);
    if (
      settings.runnerConfig !== join(root, "runner.json") ||
      settings.runnerControl !== join(root, "r.sock")
    ) {
      say("Configure requires a bundle installation with a managed Runner");
      return 2;
    }
    const identify = createVersionIdentity({
      versions: join(root, "versions"),
      platform,
    });
    const version = await identify(join(root, "current"));
    const { supervisor, verifyDefinitions } = supervision(
      root,
      settings,
      overrides,
      false,
      true,
    );
    const registeredArgs = new Map<
      InstallationSettings["services"][number]["program"],
      readonly string[]
    >();
    if (!version || !(await verifyDefinitions(registeredArgs))) {
      say("The installed version or service definitions could not be verified");
      return 2;
    }
    const service = options.service;
    if (service) {
      const unit = (entry: InstallationSettings["services"][number]) =>
        createSupervisor({
          manager: settings.manager,
          domain: settings.domain,
          services: [
            {
              name: entry.unit,
              ...(entry.definition ? { definition: entry.definition } : {}),
            },
          ],
          control: overrides.control ?? createRunnerControl(),
          holdRunner,
          report: say,
          probe: async () => true,
          verifyDefinitions: async () => true,
          command: overrides.command,
          fresh: true,
          persistent: true,
        });
      const dashboardArgs = registeredArgs.get("dashboard") ?? [];
      const dashboardPort = Number(
        dashboardArgs[dashboardArgs.indexOf("--port") + 1],
      );
      return await configureService(
        {
          stop: (entry) => unit(entry).stopServices(),
          save: (next) => writeInstallationSettings(root, next),
          remove: (entry) =>
            (overrides.removeDefinition ?? removeServiceDefinition)(
              settings,
              entry,
            ),
          portFree: (port, host) => processes.portFree(port, host),
          validate: (args) =>
            createCandidateValidator({
              workspace: settings.workspace,
              services: ["studio-web"],
              studioUrl: settings.studioUrl,
              serviceArgs: new Map([["studio-web", args]]),
            })(version.path),
          async register(args) {
            const entry = serviceEntry(
              settings.manager,
              state.id,
              service.program,
            );
            const path = definitionPath(settings.manager, entry.unit);
            if (await files.kind(path))
              return {
                problem: `A service definition already exists at ${path}; remove it before turning the service on`,
              };
            const registered = await registerServices(
              root,
              { ...settings, services: [entry] },
              [{ program: service.program, args, env: {} }],
            );
            if (registered?.services[0])
              return { entry: registered.services[0] };
            return {
              problem: (await files.kind(path))
                ? `The service could not be registered; remove ${path} before trying again`
                : "The service could not be registered",
            };
          },
          start: (entry) => unit(entry).start(),
          healthy: (next) =>
            supervision(root, next, overrides).supervisor.healthy(),
          report: say,
        },
        {
          settings,
          program: service.program,
          state: service.state,
          ...(service.host
            ? { host: service.host as ServiceAddress["host"] }
            : {}),
          ...(service.port ? { port: service.port } : {}),
          registeredArgs: registeredArgs.get(service.program),
          reserved: [
            state.port,
            state.databasePort,
            ...(Number.isInteger(dashboardPort) ? [dashboardPort] : []),
          ],
          workspace: settings.workspace,
        },
      );
    }
    const result = await configureRunner(
      {
        files,
        ...createRunnerConfiguration(
          root,
          version.path,
          settings.workspace,
          randomness.secret(),
        ),
        restart: async () =>
          (await supervisor.restartRunner()) && (await supervisor.healthy()),
        report: say,
      },
      settings.workspace,
      options.previewHost,
    );
    return result === 0 && options.releaseRepository !== undefined
      ? await saveReleaseRepository(options.releaseRepository)
      : result;
  } catch {
    say(
      "Configure could not complete; some settings may have been saved. Check the installation settings and Runner service before retrying",
    );
    return 1;
  } finally {
    await lock.release();
  }
}

/** Records the channel an installation follows, under its lock, before it looks for a release. */
async function recordChannel(
  data: string,
  channel: Channel,
  report: (line: string) => void,
): Promise<boolean> {
  const root = await privateRoot(data);
  const settings = root && (await readInstallationSettings(root));
  if (!root || !settings) return true;
  if ((settings.channel ?? "stable") === channel) return true;
  const lock = await files.lockUpgrade(root);
  if (lock.kind !== "locked") {
    report(`installation lock is ${lock.kind}`);
    return false;
  }
  try {
    const current = await readInstallationSettings(root);
    if (!current) return true;
    await updateReleaseChannel(root, current, channel);
    report(`Release channel: ${channel}`);
    return true;
  } catch {
    report("the release channel could not be saved in installation.json");
    return false;
  } finally {
    await lock.release();
  }
}

export async function managedUpgrade(
  data: string,
  force: boolean,
  overrides: ManagedOverrides = {},
  choice: Readonly<{
    channel?: Channel;
    version?: string;
    from?: boolean;
  }> = {},
): Promise<number> {
  const report = overrides.report ?? ((line: string) => console.error(line));
  if (choice.channel && !(await recordChannel(data, choice.channel, report)))
    return 1;
  const settings = await readInstallationSettings(data);
  if (!settings) {
    report("installation.json is missing, invalid or not private");
    return 2;
  }
  const platform = overrides.platform ?? nativePlatform;
  if (
    !platform ||
    (platform === "darwin-arm64"
      ? settings.manager !== "launchd"
      : settings.manager !== "systemd")
  ) {
    report("installation service manager or platform is unsupported");
    return 2;
  }
  try {
    for (const path of [settings.workspace, settings.credentials])
      if (await files.inside(data, path)) {
        report("the data folder must be outside the workspace and credentials");
        return 2;
      }
    if (settings.runnerControl) {
      const parent = await privateRoot(dirname(settings.runnerControl));
      if (!parent || !(await files.inside(parent, data))) {
        report(
          "the Runner control directory must be private and inside the data folder",
        );
        return 2;
      }
    }
    const root = await realpath(data);
    const versions = resolve(root, "versions");
    await mkdir(versions, { mode: 0o700 }).catch((error) => {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    });
    if (!(await privateRoot(versions))) {
      report("the versions folder is not private");
      return 2;
    }
    const state = await files.readState(root);
    if (
      !state ||
      state.workspace !== settings.workspace ||
      state.credentials !== settings.credentials
    ) {
      report("installation state is missing or does not match its services");
      return 2;
    }
    const { components, supervisor, verifyDefinitions, definitionPaths } =
      supervision(root, settings, overrides);
    const verifier = overrides.verifier ?? createReleaseVerifier();
    const installation = createInstallation({
      root,
      versions,
      identify: createVersionIdentity({
        versions,
        platform,
      }),
      validate: async (candidate) => {
        const serviceArgs = new Map();
        if (!(await verifyDefinitions(serviceArgs)))
          return ["service definitions do not target this installation safely"];
        const definitions = await definitionPaths();
        if (!definitions)
          return ["service definition paths cannot be inspected"];
        const validate = createCandidateValidator({
          workspace: settings.workspace,
          services: components.flatMap(({ program }) =>
            program === "dashboard" ? [] : [program],
          ),
          runnerConfig: settings.runnerConfig,
          studioUrl: settings.studioUrl,
          serviceArgs,
          extraPaths: [
            ...settings.extraPaths,
            ...definitions,
            ...(settings.logRotation ? [settings.logRotation.definition] : []),
            resolve(root, "installation.json"),
          ],
        });
        const problems = await validate(candidate);
        if (problems.length) return problems;
        const after = await definitionPaths();
        const currentSettings = await readInstallationSettings(root);
        const afterArgs = new Map();
        return after &&
          JSON.stringify(after) === JSON.stringify(definitions) &&
          JSON.stringify(currentSettings) === JSON.stringify(settings) &&
          (await verifyDefinitions(afterArgs)) &&
          JSON.stringify([...afterArgs]) === JSON.stringify([...serviceArgs])
          ? []
          : ["service definitions changed during validation"];
      },
      ...supervisor,
      ...(overrides.database ??
        installationDatabase(root, state, processes, report)),
    });
    const source =
      overrides.source ??
      createGithubReleaseSource(Boolean(overrides.verifier));
    const selection = upgradeSelection(choice, settings.channel);
    const channel =
      selection.kind === "channel" ? selection.channel : "requested";
    const result = await upgrade(
      {
        files,
        source: {
          async latest(request) {
            if (
              (await readInstallationSettings(root))?.repository !==
              request.repository
            )
              return {
                kind: "refused",
                reason: "the release repository changed; retry the upgrade",
              };
            return source.latest(request);
          },
        },
        stager: createReleaseStager(verifier),
        installation,
      },
      {
        data: root,
        release: {
          root: versions,
          repository: settings.repository,
          platform,
          selection,
        },
        force,
        fenceToken: randomness.secret() + randomness.secret(),
        explicit: Boolean(choice.version) || Boolean(choice.from),
      },
    );
    report(
      "reason" in result
        ? `${result.kind}: ${result.reason}`
        : result.kind === "upgraded"
          ? `upgraded to ${result.commit}`
          : result.kind === "no-newer"
            ? `already current: the newest release on the ${channel} channel is ${result.newest}`
            : "already current",
    );
    if (!["upgraded", "already-current", "no-newer"].includes(result.kind))
      return 1;
    if (settings.manager !== "launchd") return 0;
    const lock = await files.lockUpgrade(root);
    if (lock.kind !== "locked") {
      report(`Log rotation: installation lock is ${lock.kind}; rerun upgrade`);
      return 1;
    }
    try {
      const rotation = await ensureLogRotation({
        read: () => readInstallationSettings(root),
        register: () => ensureLogRotationDefinition(root, state.id),
        save: (current, entry) => updateLogRotation(root, current, entry),
        state: (unit) => supervisor.state(unit),
        load: (current) =>
          overrides.loadRotation
            ? overrides.loadRotation(current)
            : loadLogRotation(current),
        report,
      });
      return rotation === "failed" ? 1 : 0;
    } finally {
      await lock.release();
    }
  } catch {
    report("upgrade could not safely inspect the local installation");
    return 1;
  }
}

async function install(
  input: UpInput,
  dashboardPort: number,
  releaseRepository: string,
): Promise<number> {
  const platform = nativePlatform;
  if (!platform || !input.bundled) {
    report("install must run from a release binary on a supported platform");
    return 2;
  }
  if (!(serviceHosts as readonly string[]).includes(input.webHost)) {
    report("install requires a loopback or wildcard Studio web address");
    return 2;
  }
  if (!(await processes.portFree(dashboardPort))) {
    report(`dashboard port ${dashboardPort} is in use on 127.0.0.1`);
    return 2;
  }
  const indexFile = Bun.file(join(input.repository, "release.json"));
  if (!(await indexFile.exists()) || indexFile.size > 1024 * 1024) {
    report(
      "keep release.json and the platform archive next to the bootstrap binary",
    );
    return 2;
  }
  const index = await indexFile.bytes();
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(index));
  } catch {
    report("release.json is invalid");
    return 2;
  }
  const release = readRelease(raw);
  if (release.kind !== "release") {
    report("release.json is invalid");
    return 2;
  }
  const bundle = release.value.bundles[platform];
  if (!bundle) {
    report(`release has no ${platform} bundle`);
    return 2;
  }
  const archiveFile = Bun.file(join(input.repository, bundle.archive));
  if (!(await archiveFile.exists()) || archiveFile.size > 1040 * 1024 * 1024) {
    report("platform archive is missing or too large");
    return 2;
  }
  const requireAttestation = requiresLocalAttestation(releaseRepository);
  const evidence =
    (await readReleaseFile(
      await realpath(input.repository),
      "release.evidence",
      8 * 1024 * 1024,
    )) ?? new Uint8Array();
  if (requireAttestation && !evidence.length) {
    report("release.evidence is required for GitHub provenance");
    return 2;
  }
  const [parent, workspace, credentials] = await Promise.all(
    [dirname(input.data), input.workspace, input.credentials].map(
      async (path) =>
        (await files.kind(path)) === "folder"
          ? realpath(path).catch(() => null)
          : null,
    ),
  );
  if (!parent || !workspace || !credentials) {
    report(
      "the workspace, credentials and installation parent must be existing directories",
    );
    return 2;
  }
  const data = join(parent, basename(input.data));
  if (
    ![data, workspace, credentials].every((path) =>
      /^[A-Za-z0-9_./-]+$/.test(path),
    )
  ) {
    report(
      "installation, workspace and credentials must use plain path characters",
    );
    return 2;
  }
  if (
    [workspace, credentials].some(
      (folder) =>
        folder === "/" ||
        folder === data ||
        folder.startsWith(`${data}/`) ||
        data.startsWith(`${folder}/`),
    )
  ) {
    report("workspace and credentials must be separate from the installation");
    return 2;
  }
  const versions = join(data, "versions");
  const control = join(data, "r.sock");
  if (Buffer.byteLength(`${control}.hold`) >= 104) {
    report("the installation path is too long for Runner control");
    return 2;
  }
  if ((await files.kind(data)) !== null) {
    report(`installation requires a new directory: ${data}`);
    return 2;
  }
  const image = installImageRefusal(
    sessionImage,
    await prepareSessionImage({ docker, report }, sessionImage),
  );
  if (image) {
    report(image);
    return 2;
  }
  try {
    await mkdir(data, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    report(`installation requires a new directory: ${data}`);
    return 2;
  }
  if ((await privateRoot(data)) !== data) {
    report(`installation directory is not private: ${data}`);
    return 2;
  }
  await mkdir(versions, { mode: 0o700 });
  const candidate = await createReleaseStager(createReleaseVerifier()).stage({
    root: versions,
    index,
    evidence,
    requireAttestation,
    archive: await archiveFile.bytes(),
    repository: releaseRepository,
    commit: release.value.commit,
    platform,
  });
  if (candidate.kind !== "staged") {
    report(candidate.reason);
    return 2;
  }
  await symlink(candidate.folder, join(data, "current"));
  await syncDirectory(data);
  const manager = platform === "darwin-arm64" ? "launchd" : "systemd";
  return up(
    {
      docker,
      processes,
      files,
      randomness,
      report,
      async startManaged(services, state) {
        const studioUrl = `http://127.0.0.1:${input.port}`;
        const webAddress: ServiceAddress = {
          host: input.webHost as ServiceAddress["host"],
          port: input.webPort,
        };
        const dashboardUrl = `http://127.0.0.1:${dashboardPort}/`;
        const installedServices: readonly ServiceCommand[] = [
          ...services,
          {
            program: "dashboard",
            args: ["--port", String(dashboardPort)],
            env: {
              DATABASE_URL: databaseUrl(state, "dashboard"),
              DASHBOARD_DATA: data,
            },
          },
        ];
        const settings: InstallationSettings = {
          version: 1,
          repository: releaseRepository,
          ...(release.value.version === undefined
            ? { channel: "test" as const }
            : {}),
          manager,
          ...(manager === "launchd"
            ? { domain: `gui/${process.getuid?.()}` }
            : {}),
          workspace,
          credentials,
          services: installedServices.map(({ program }) =>
            serviceEntry(manager, state.id, program),
          ),
          runnerConfig: join(data, "runner.json"),
          runnerControl: control,
          studioUrl,
          healthUrls: [
            ...(services.some(({ program }) => program === "studio-web")
              ? [healthUrl(webAddress)]
              : []),
            dashboardUrl,
          ],
          extraPaths: [],
          addresses: { "studio-web": webAddress },
        };
        const validate = createCandidateValidator({
          workspace,
          services: services.flatMap(({ program }) =>
            program === "dashboard" ? [] : [program],
          ),
          runnerConfig: settings.runnerConfig,
          studioUrl,
          serviceArgs: new Map(
            services.map(({ program, args }) => [
              program,
              program === "runner" ? [...args, "--control", control] : args,
            ]),
          ),
        });
        const problems = await validate(candidate.folder);
        if (problems.length) {
          problems.forEach(report);
          return false;
        }
        const registered = await registerServices(
          data,
          settings,
          installedServices,
        );
        if (!registered) {
          report(`Service registration did not complete; inspect ${data}`);
          return false;
        }
        if (manager === "launchd")
          registered.logRotation = await registerLogRotation(data, state.id);
        await writeFile(
          join(data, "installation.json"),
          JSON.stringify(registered),
          { mode: 0o600, flag: "wx" },
        );
        await syncDirectory(data);
        const { supervisor, verifyDefinitions } = supervision(
          data,
          registered,
          {},
          true,
        );
        if (!(await verifyDefinitions())) {
          report(`Service definitions did not verify; inspect ${data}`);
          return false;
        }
        if (
          !(await supervisor.start()) ||
          !(await supervisor.healthy()) ||
          (registered.logRotation && !(await loadLogRotation(registered)))
        ) {
          const runner = await supervisor.stopRunner({
            force: false,
            rollback: true,
            fenceToken: randomness.secret() + randomness.secret(),
          });
          const servicesStopped = await supervisor.stopServices();
          report(
            `Startup failed; ${runner === "stopped" && servicesStopped ? "services were stopped" : "service stop could not be confirmed"}. Database retained; installation state is in ${data}`,
          );
          return false;
        }
        report(`Installed ${candidate.commit} in ${data}`);
        report(`Dashboard: ${dashboardUrl}`);
        return true;
      },
    },
    { ...input, repository: candidate.folder, data, workspace, credentials },
  );
}

/**
 * The operating system user's name; empty when it cannot be read. Bun's
 * `userInfo()` reads only the environment, so `id -un` answers without it.
 */
const systemUser = () => {
  const named = process.env.USER || process.env.LOGNAME;
  if (named) return named;
  try {
    const id = Bun.spawnSync(["id", "-un"], { stderr: "ignore" });
    return id.exitCode === 0 ? id.stdout.toString().trim() : "";
  } catch {
    return "";
  }
};

export async function main(
  argv: readonly string[],
  overrides: ManagedOverrides = {},
): Promise<number> {
  if (argv[0] === "build-assets") {
    if (argv.length > 3 || !argv[1]) {
      report("usage: quatilo build-assets <output> [metafile]");
      return 2;
    }
    await Bun.write(argv[1], await buildTemplateAsset(repository, argv[2]));
    return 0;
  }
  const command = parseCommand(argv);
  if (isArgumentsRefused(command)) {
    for (const p of command.problems) report(p);
    return 2;
  }
  if (command.command === "init") {
    const template = await readTemplate(repository, command.demo);
    if (typeof template === "string") {
      report(template);
      return 1;
    }
    return init(
      { files, report },
      {
        folder: resolve(command.folder),
        template,
        systemUser: systemUser(),
        ...(command.demo ? { demo: { now: new Date().toISOString() } } : {}),
      },
    );
  }
  if (command.command === "version") {
    console.log(versionLine(runningVersion()));
    return 0;
  }
  const data = resolve(command.data ?? resolve(homedir(), ".quatilo"));
  if (
    command.command === "status" ||
    command.command === "logs" ||
    command.command === "rotate-logs" ||
    command.command === "uninstall"
  )
    return managedLifecycle(command, data, overrides);
  if (command.command === "configure")
    return managedConfigure(data, command, overrides);
  if (command.command === "doctor")
    return doctor(
      {
        docker,
        processes,
        files,
        machine: createMachine(),
        installation: readInstallationView,
        print: (line) => console.log(line),
      },
      {
        platform:
          process.platform === "darwin" || process.platform === "linux"
            ? process.platform
            : "other",
        user: userInfo().username,
        data,
        workspace: command.workspace && resolve(command.workspace),
        credentials: command.credentials && resolve(command.credentials),
        port: command.port,
        databasePort: command.databasePort,
        webPort: command.webPort,
        webHost: command.webHost,
        pull: command.pull,
        image: sessionImage,
        repository,
        bundled,
      },
    );
  if (command.command === "upgrade") {
    // `--studio-web off` turns the web app off, exactly as
    // `configure --studio-web off`, before the upgrade reads the services it
    // validates, stops, starts, checks and restores on rollback.
    if (command.studioWebOff) {
      const settings = await readInstallationSettings(data);
      if (settings && serviceOn(settings, "studio-web")) {
        const off = await managedConfigure(
          data,
          { service: { program: "studio-web", state: "off" } },
          overrides,
        );
        if (off !== 0) {
          (overrides.report ?? report)(
            "The upgrade did not start; fix the problem above and run it again",
          );
          return off;
        }
      }
    }
    const from = command.from;
    const choice = {
      ...(command.channel === undefined ? {} : { channel: command.channel }),
      ...(command.version === undefined ? {} : { version: command.version }),
      from: from !== null,
    };
    return managedUpgrade(
      data,
      command.force,
      from === null
        ? overrides
        : {
            ...overrides,
            source: {
              latest(request) {
                return createLocalReleaseSource(
                  resolve(from),
                  Boolean(overrides.verifier) ||
                    requiresLocalAttestation(request.repository),
                ).latest(request);
              },
            },
          },
      choice,
    );
  }
  if ("username" in command) {
    const installed = await readInstallationSettings(data);
    const account = (path: string, compiled: boolean) =>
      accountCommand(
        { files, processes, report },
        {
          repository: path,
          bundled: compiled,
          data,
          command: command.command,
          username: command.username,
        },
      );
    if (!installed) return account(repository, bundled);
    const lock = await files.lockUpgrade(data);
    if (lock.kind !== "locked") {
      report(`installation lock is ${lock.kind}`);
      return 1;
    }
    try {
      const journal = await files.readJournal(data);
      if (
        journal.kind === "invalid" ||
        (journal.kind === "journal" &&
          !["healthy", "restored"].includes(journal.value.phase))
      ) {
        report(
          "complete the installation upgrade or recovery before changing accounts",
        );
        return 1;
      }
      return await account(join(data, "current"), true);
    } finally {
      await lock.release();
    }
  }
  const chosen = folders(
    command,
    (await files.kind("workspace")) === "folder" &&
      (await files.kind("credentials")) === "folder",
  );
  if (isArgumentsRefused(chosen)) {
    for (const p of chosen.problems) report(p);
    return 2;
  }
  const stopRequested = new Promise<void>((done) => {
    for (const signal of ["SIGINT", "SIGTERM"] as const)
      process.on(signal, () => done());
  });
  const input = {
    repository,
    bundled,
    workspace: resolve(chosen.workspace),
    credentials: resolve(chosen.credentials),
    data,
    port: command.port,
    databasePort: command.databasePort,
    webPort: command.webPort,
    webHost: command.webHost,
    studioWeb: command.studioWeb,
    ...(command.previewHost === undefined
      ? {}
      : { previewHost: command.previewHost }),
    systemUser: systemUser(),
    userAdd: `${command.command === "install" ? shellWord(`${data}/current/quatilo`) : "quatilo"} user add --data ${shellWord(data)}`,
    stopRequested,
  };
  return command.command === "install"
    ? install(
        input,
        command.dashboardPort ?? defaults.dashboardPort,
        command.releaseRepository ?? defaultReleaseRepository,
      )
    : up({ docker, processes, files, randomness, report }, input);
}

/**
 * The upgrade step the candidate's schema preparation runs, with the
 * installation's services stopped and its dump taken: an installation whose
 * PostgreSQL container still takes the superuser's password from its
 * environment gets the private password file and a container on the same
 * volume that reads it. Outside an installation's versions folder it does
 * nothing.
 */
export async function adoptInstallationPasswordFile(
  bundle: string,
  url: string,
): Promise<void> {
  const versions = dirname(bundle);
  if (basename(versions) !== "versions") return;
  const root = await privateRoot(dirname(versions));
  const settings = root ? await readInstallationSettings(root) : null;
  const state = root && settings ? await files.readState(root) : null;
  if (
    !root ||
    !settings ||
    !state ||
    state.workspace !== settings.workspace ||
    state.credentials !== settings.credentials ||
    url !== databaseUrl(state, "superuser")
  )
    throw new Error("the installation's state does not match its database");
  const result = await adoptPasswordFile(
    { docker, files },
    {
      name: containerName(state),
      port: state.databasePort,
      passwordFile: join(root, postgresPasswordFile),
      password: state.passwords.superuser,
    },
  );
  if (result !== "kept" && result !== "adopted")
    throw new Error(
      `PostgreSQL could not move to its password file: ${result === "restored" ? "the earlier container was restored" : result === "missing" ? "Docker cannot describe the container" : "the earlier container could not be restored"}`,
    );
}

if (import.meta.main) {
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (error) {
    report(
      `quatilo stopped on a defect: ${(error as { message?: string }).message ?? String(error)}`,
    );
    process.exit(1);
  }
}
