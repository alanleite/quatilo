import {
  healthChecks,
  type InstallationSettings,
  serviceOn,
} from "../domain/installation-settings.ts";
import {
  containerCheck,
  exitCode,
  healthCheck,
  type InstalledVersion,
  journalCheck,
  keptLines,
  line,
  logCommand,
  logFiles,
  rotatedFiles,
  rotationCheck,
  rotationLabel,
  rotationLimits,
  type ServiceUnit,
  type UnitState,
  unitCheck,
  versionCheck,
} from "../domain/lifecycle.ts";
import { containerName, type State } from "../domain/state.ts";
import { type BuildVersion, versionLine } from "../domain/version.ts";
import type {
  Docker,
  Files,
  HttpProbe,
  Installation,
  LogFiles,
  Processes,
  RunnerControl,
  ServiceManager,
} from "../ports.ts";

type Installed = Readonly<{
  data: string;
  settings: InstallationSettings;
  state: State;
}>;

export const unitOf = (entry: {
  readonly unit: string;
  readonly definition?: string;
}): ServiceUnit => ({ name: entry.unit, definition: entry.definition });

export async function status(
  ports: Readonly<{
    docker: Pick<Docker, "containerState">;
    manager: Pick<ServiceManager, "state">;
    files: Pick<Files, "readJournal">;
    http: HttpProbe;
    runner: Pick<RunnerControl, "pid" | "request" | "fence"> | null;
    version: () => Promise<InstalledVersion | null>;
    /** The CLI running this command, which can differ from the installed release. */
    cli: BuildVersion;
    print: (line: string) => void;
  }>,
  { data, settings, state }: Installed,
): Promise<0 | 1> {
  ports.print(`Installation ${state.id}: ${data}`);
  ports.print(`CLI: ${versionLine(ports.cli)}`);
  ports.print(`Workspace: ${settings.workspace}`);
  ports.print(`Credentials: ${settings.credentials}`);
  const services = await Promise.all(
    settings.services.map(async (entry) => {
      const observed = await ports.manager.state(unitOf(entry));
      if (entry.program !== "runner" || observed.kind !== "running")
        return unitCheck(entry.program, entry.unit, observed);
      const path = settings.runnerControl;
      const control = ports.runner;
      const pid = path && control ? await control.pid(path) : null;
      if (!path || !control || pid !== observed.pid)
        return unitCheck(entry.program, entry.unit, observed, {
          pid,
          fence: "clear",
          status: "unavailable",
        });
      const fence = await control.fence(path, { action: "read" });
      const status = await control.request(path, "status");
      return unitCheck(entry.program, entry.unit, observed, {
        pid: await control.pid(path),
        fence,
        status,
      });
    }),
  );
  const name = containerName(state);
  const studioUrl = settings.studioUrl ?? `http://127.0.0.1:${state.port}`;
  const checks = [
    versionCheck(await ports.version()),
    ...services,
    ...(settings.manager === "launchd"
      ? [
          rotationCheck(
            settings.logRotation
              ? {
                  unit: unitOf(settings.logRotation),
                  state: await ports.manager.state(
                    unitOf(settings.logRotation),
                  ),
                }
              : null,
            data,
          ),
        ]
      : []),
    containerCheck(
      name,
      state.databasePort,
      await ports.docker.containerState(name),
    ),
    ...(await Promise.all(
      healthChecks({ ...settings, studioUrl }).map(
        async ({ address, unauthorized }) =>
          healthCheck(
            address,
            unauthorized ? "unauthorized" : "ok",
            await ports.http.status(address),
          ),
      ),
    )),
  ];
  const journal = journalCheck(data, await ports.files.readJournal(data));
  for (const check of journal ? [...checks, journal] : checks)
    ports.print(line(check));
  if (settings.services.some(({ program }) => program === "studio"))
    ports.print(`Studio URL: ${studioUrl}`);
  if (!serviceOn(settings, "studio-web"))
    ports.print("ok       Studio web app: off");
  return exitCode(journal ? [...checks, journal] : checks);
}

export async function logs(
  ports: Readonly<{
    files: Pick<Files, "kind">;
    processes: Pick<Processes, "run">;
    report: (line: string) => void;
  }>,
  { data, settings }: Pick<Installed, "data" | "settings">,
  options: Readonly<{ service: string; follow: boolean; lines: number }>,
): Promise<number> {
  const entry = settings.services.find(
    ({ program }) => program === options.service,
  );
  if (!entry) {
    ports.report(
      options.service === "studio-web"
        ? "The Studio web app is off in this installation"
        : `No recorded service named ${options.service}`,
    );
    return 2;
  }
  const paths =
    settings.manager === "launchd" ? logFiles(data, entry.program) : [];
  const present =
    settings.manager === "launchd" && !options.follow
      ? (
          await Promise.all(
            paths.map(async (path) =>
              (await ports.files.kind(path)) === "file" ? [path] : [],
            ),
          )
        ).flat()
      : paths;
  if (settings.manager === "launchd" && present.length === 0) {
    ports.report(`${entry.program} has not written a log yet`);
    return 0;
  }
  return ports.processes.run(
    logCommand({
      manager: settings.manager,
      unit: entry.unit,
      files: present,
      lines: options.lines,
      follow: options.follow,
    }),
    {},
    "none",
  );
}

export async function rotateLogs(
  ports: Readonly<{
    files: Pick<Files, "lockUpgrade">;
    readSettings: () => Promise<InstallationSettings | null>;
    logs: LogFiles;
    report: (line: string) => void;
  }>,
  data: string,
): Promise<0 | 1 | 2> {
  const lock = await ports.files.lockUpgrade(data);
  if (lock.kind === "busy") return 0;
  if (lock.kind !== "locked") {
    ports.report(
      `Installation lock is ${lock.kind}; log rotation could not run`,
    );
    return 1;
  }
  try {
    const settings = await ports.readSettings();
    if (settings?.manager !== "launchd" || !settings.logRotation) {
      ports.report("This installation has no log rotation agent");
      return 2;
    }
    let failed = false;
    for (const path of rotatedFiles(
      data,
      settings.services.map(({ program }) => program),
    )) {
      if (
        (await ports.logs.rotate(
          path,
          rotationLimits.bytes,
          rotationLimits.keep,
        )) === "failed"
      ) {
        ports.report(`Could not rotate ${path}`);
        failed = true;
      }
    }
    return failed ? 1 : 0;
  } finally {
    await lock.release();
  }
}

export async function uninstall(
  ports: Readonly<{
    docker: Pick<Docker, "containerState" | "remove">;
    files: Pick<Files, "readJournal" | "lockUpgrade">;
    load: () => Promise<
      | (Pick<Installed, "settings" | "state"> &
          Readonly<{
            supervisor: ServiceManager & Pick<Installation, "stopRunner">;
            runnerPid: () => Promise<number | null>;
            fenceToken: string;
          }>)
      | null
    >;
    report: (line: string) => void;
  }>,
  data: string,
): Promise<0 | 1 | 2> {
  const lock = await ports.files.lockUpgrade(data);
  const blocked = (message: string) => {
    ports.report(message);
    return 1 as const;
  };
  const retry = (message: string) =>
    blocked(`${message}; fix the problem and rerun quatilo uninstall`);
  if (lock.kind !== "locked")
    return blocked(`Installation lock is ${lock.kind}`);
  try {
    const installed = await ports.load();
    if (!installed) {
      ports.report("The installation settings or state cannot be read safely");
      return 2;
    }
    const { settings, state, supervisor } = installed;
    const journal = journalCheck(data, await ports.files.readJournal(data));
    if (journal) return blocked(line(journal));
    const suffix = settings.manager === "systemd" ? ".service" : "";
    if (
      settings.services.some(
        ({ unit, program }) =>
          unit !== `quatilo-${state.id}-${program}${suffix}`,
      ) ||
      (settings.logRotation &&
        settings.logRotation.unit !== rotationLabel(state.id))
    ) {
      ports.report(
        "A recorded service unit does not belong to this installation",
      );
      return 2;
    }
    const runner = settings.services.find(
      ({ program }) => program === "runner",
    );
    if (runner) {
      const observed = await supervisor.state(unitOf(runner));
      if (observed.kind === "unknown")
        return retry("The Runner's unit state is unknown");
      if (["running", "restarting", "loaded"].includes(observed.kind)) {
        const stopped = await supervisor.stopRunner({
          force: false,
          rollback: false,
          fenceToken: installed.fenceToken,
        });
        if (stopped !== "stopped")
          return retry(
            `Could not safely drain and stop the Runner (${stopped})`,
          );
      } else if ((await installed.runnerPid()) !== null) {
        return retry(
          "The Runner control socket still answers for a stopped or missing unit",
        );
      }
    }
    const entries = [
      ...(runner ? [runner] : []),
      ...settings.services.filter(({ program }) => program !== "runner"),
      ...(settings.logRotation ? [settings.logRotation] : []),
    ];
    for (const entry of entries)
      if (
        !(await supervisor.remove(
          unitOf(entry),
          entry.definitionDigest,
          entry.unit === runner?.unit,
        ))
      )
        return retry(
          entry.definitionDigest
            ? `Could not remove unit ${entry.unit}`
            : `Unit ${entry.unit} has no recorded definition digest, so its definition is not removed automatically; remove it with the service manager`,
        );
    const name = containerName(state);
    const container = await ports.docker.containerState(name);
    if (container === "unknown")
      return retry(`Could not read PostgreSQL container ${name}`);
    if (container !== "missing") {
      await ports.docker.remove(name);
      if ((await ports.docker.containerState(name)) !== "missing")
        return retry(`Could not remove PostgreSQL container ${name}`);
    }
    for (const message of keptLines({
      id: state.id,
      volume: name,
      data,
      workspace: settings.workspace,
      credentials: settings.credentials,
    }))
      ports.report(message);
    return 0;
  } catch {
    return retry("Uninstall could not complete safely");
  } finally {
    await lock.release();
  }
}

type RotationEntry = NonNullable<InstallationSettings["logRotation"]>;

/**
 * Gives a macOS installation the log rotation agent it lacks, such as one
 * made before the agent existed: `upgrade` calls it after a successful or
 * already current upgrade, under the installation lock. A recorded agent that
 * launchd does not know is loaded again.
 */
export async function ensureLogRotation(
  ports: Readonly<{
    read: () => Promise<InstallationSettings | null>;
    register: () => Promise<RotationEntry>;
    save: (
      settings: InstallationSettings,
      entry: RotationEntry,
    ) => Promise<void>;
    state: (unit: ServiceUnit) => Promise<UnitState>;
    load: (settings: InstallationSettings) => Promise<boolean>;
    report: (line: string) => void;
  }>,
): Promise<"skipped" | "ready" | "failed"> {
  try {
    const settings = await ports.read();
    if (settings?.manager !== "launchd") return "skipped";
    let entry = settings.logRotation;
    if (!entry) {
      entry = await ports.register();
      await ports.save(settings, entry);
      ports.report(`Log rotation: added ${entry.unit}`);
    }
    const recorded = { ...settings, logRotation: entry };
    if ((await ports.state(unitOf(entry))).kind !== "missing") return "ready";
    if (await ports.load(recorded)) return "ready";
    ports.report(`Log rotation: ${entry.unit} could not be loaded`);
    return "failed";
  } catch {
    ports.report("Log rotation: the agent could not be added");
    return "failed";
  }
}
