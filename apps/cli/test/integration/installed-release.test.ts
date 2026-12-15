import { expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { releaseArchive } from "../../../../scripts/release-archive";
import { releaseManifest } from "../../../../scripts/release-manifest";
import { files } from "../../src/adapters/files";
import { readInstallationSettings } from "../../src/adapters/installation-settings";
import { loadLogRotation } from "../../src/adapters/register-services.ts";
import { createRunnerControl } from "../../src/adapters/runner-control";
import { runSupervisorCommand } from "../../src/adapters/supervisor";
import {
  containerName,
  databaseUrl,
  postgresImage,
  type State,
} from "../../src/domain/state";
import {
  disposableParent,
  platform,
  removeInstallation,
  reservePorts,
  run,
  signIn,
} from "./installed-release-fixture";

const repository = resolve(import.meta.dir, "../../../..");
const archiveName = (target: "darwin-arm64" | "linux-x64") =>
  `quatilo-${target}.tar.gz`;

async function release(
  folder: string,
  root: string,
  target: NonNullable<typeof platform>,
  commit: string,
): Promise<Uint8Array> {
  const timestamp = "2026-12-14T12:00:00Z";
  const manifest = await releaseManifest({
    root: repository,
    output: folder,
    platform: target,
    commit,
    timestamp,
  });
  const archivePath = join(root, archiveName(target));
  await rm(archivePath, { force: true });
  await releaseArchive(folder, manifest, archivePath);
  const archive = await Bun.file(archivePath).bytes();
  const digest = `sha256:${new Bun.CryptoHasher("sha256").update(archive).digest("hex")}`;
  const bundle = (platform: NonNullable<typeof target>) => ({
    archive: archiveName(platform),
    digest,
    manifest: { ...manifest, platform },
  });
  const index = new TextEncoder().encode(
    JSON.stringify({
      commit,
      timestamp,
      bundles: {
        "darwin-arm64": bundle("darwin-arm64"),
        "linux-x64": bundle("linux-x64"),
      },
    }),
  );
  await writeFile(join(root, "release.json"), index);
  return index;
}

async function compileMigrations(
  root: string,
  output: string,
  broken: boolean,
) {
  const original = join(repository, "scripts/db-prepare.ts");
  const source = (await readFile(original, "utf8"))
    .replace(
      /(from |import\()"(\.\.?\/[^"]+)"/g,
      (_match, prefix: string, path: string) =>
        `${prefix}"${resolve(repository, "scripts", path)}"`,
    )
    .replace(
      'from "postgres"',
      `from "${fileURLToPath(import.meta.resolve("postgres"))}"`,
    );
  const extended = source.replace(
    /(\n\];\n\nexport async function prepareDatabase)/,
    `\n  { name: "upgrade-proof-001", text: "create table quatilo.upgrade_proof (id integer)" },${broken ? '\n  { name: "upgrade-proof-002", text: "create table quatilo.upgrade_interrupted (id integer); select 1/0" },' : ""}$1`,
  );
  if (extended === source)
    throw new Error("cannot extend the disposable migration registry");
  const fixture = join(root, "db-prepare.ts");
  await writeFile(fixture, extended);
  await run(
    [
      "bun",
      "build",
      "--compile",
      "--no-compile-autoload-dotenv",
      "--no-compile-autoload-bunfig",
      ...(platform === "linux-x64" ? ["--target=bun-linux-x64-baseline"] : []),
      "--define=QUATILO_BUNDLED=true",
      fixture,
      `--outfile=${output}`,
    ],
    repository,
  );
}

async function eventually(check: () => Promise<unknown>, ms = 60_000) {
  const until = Date.now() + ms;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > until) throw error;
      await Bun.sleep(1_000);
    }
  }
}

/** The superuser's password is only in the private file the container mounts read only. */
async function passwordHidden(data: string, state: State) {
  const password = state.passwords.superuser;
  const file = join(data, "postgres-password");
  expect((await stat(file)).mode & 0o777).toBe(0o600);
  expect(await readFile(file, "utf8")).toBe(password);
  const inspected = await runSupervisorCommand([
    "docker",
    "container",
    "inspect",
    containerName(state),
  ]);
  expect(inspected.code).toBe(0);
  expect(inspected.output).toContain(
    "POSTGRES_PASSWORD_FILE=/run/secrets/postgres-password",
  );
  expect(inspected.output).not.toContain(password);
  const processes = await runSupervisorCommand(["ps", "-axww", "-o", "args="]);
  expect(processes.code).toBe(0);
  expect(processes.output).not.toContain(password);
}

/** Recreates the container on its volume as an earlier version made it, with the password in its environment. */
async function earlierContainer(data: string, state: State) {
  const name = containerName(state);
  for (const argv of [
    ["docker", "rm", "--force", name],
    [
      "docker",
      "run",
      "--detach",
      "--name",
      name,
      "--restart",
      "unless-stopped",
      "--env",
      "POSTGRES_USER=quatilo",
      "--env",
      `POSTGRES_PASSWORD=${state.passwords.superuser}`,
      "--env",
      "POSTGRES_DB=quatilo",
      "--publish",
      `127.0.0.1:${state.databasePort}:5432`,
      "--volume",
      `${name}:/var/lib/postgresql/data`,
      postgresImage,
    ],
  ])
    expect((await runSupervisorCommand(argv)).code).toBe(0);
  await rm(join(data, "postgres-password"));
  await eventually(async () => {
    const ready = await runSupervisorCommand([
      "docker",
      "exec",
      name,
      "pg_isready",
      "--username",
      "quatilo",
      "--dbname",
      "quatilo",
      "--host",
      "127.0.0.1",
    ]);
    if (ready.code !== 0) throw new Error("PostgreSQL is not ready");
  });
}

test.skipIf(platform === null)(
  "installs binaries, configures the Runner, preserves settings and accounts through upgrade, and rolls back a failed migration",
  async () => {
    if (!platform) throw new Error("unsupported platform");
    const root = await realpath(
      await mkdtemp(join(disposableParent(), "q-release-")),
    );
    const bundled = join(root, "bundle");
    const data = join(root, "installation");
    const credentials = join(root, "credentials");
    const workspace = join(root, "workspace");
    const listeners = reservePorts(8);
    const [
      studioPort,
      webPort,
      databasePort,
      dashboardPort,
      secondStudioPort,
      secondWebPort,
      secondDatabasePort,
      secondDashboardPort,
    ] = listeners.map(({ port }) => String(port));
    const secondRoot = join(root, "second");
    const secondData = join(secondRoot, "installation");
    try {
      await mkdir(credentials, { mode: 0o700 });
      if (process.env.QUATILO_SYNTHETIC_SCOPE) {
        const bin = join(root, "bin");
        await mkdir(bin);
        const docker = join(bin, "docker");
        const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
        const variables = Object.entries(process.env).filter(
          ([key]) =>
            key === "QUATILO_REAL_DOCKER" ||
            /^QUATILO_SYNTHETIC_[A-Z_]+$/.test(key),
        );
        await writeFile(
          docker,
          [
            "#!/bin/sh",
            ...variables.map(
              ([key, value]) => `export ${key}=${quote(value ?? "")}`,
            ),
            `exec ${quote(Bun.which("docker") ?? "")} "$@"`,
          ].join("\n"),
        );
        await chmod(docker, 0o700);
      }
      await cp(join(repository, "examples/workspace"), workspace, {
        recursive: true,
        filter: (path) =>
          !/^(?:\.env(?:\.|$)|node_modules$|plugins$)/i.test(basename(path)),
      });
      await run(
        [
          "env",
          "QUATILO_PRIVATE_RELEASE=true",
          "QUATILO_RELEASE_REPOSITORY=internal/quatilo",
          "bun",
          join(repository, "scripts/release-build.ts"),
          platform,
          bundled,
        ],
        repository,
      );
      const initial = "a".repeat(40);
      const bootstrap = await release(bundled, root, platform, initial);
      for (const listener of listeners) listener.stop(true);
      await run(["tar", "-xf", archiveName(platform), "quatilo"], root);
      await run(["chmod", "700", join(root, "quatilo")], root);
      const install = (
        source: string,
        previewHost = "10.42.0.216",
        releaseRepository = "internal/quatilo",
      ) =>
        run(
          [
            join(root, "quatilo"),
            "install",
            "--data",
            data,
            "--workspace",
            source,
            "--credentials",
            credentials,
            "--port",
            studioPort,
            "--web-port",
            webPort,
            "--database-port",
            databasePort,
            "--dashboard-port",
            dashboardPort,
            "--preview-host",
            previewHost,
            "--release-repository",
            releaseRepository,
          ],
          root,
        );
      const unitKnown = async (
        settings: NonNullable<
          Awaited<ReturnType<typeof readInstallationSettings>>
        >,
        unit: string,
      ) =>
        settings.manager === "systemd"
          ? (
              await runSupervisorCommand([
                "systemctl",
                "--user",
                "show",
                unit,
                "--property=LoadState",
                "--value",
              ])
            ).output.trim() !== "not-found"
          : (
              await runSupervisorCommand([
                "launchctl",
                "print",
                `${settings.domain}/${unit}`,
              ])
            ).code === 0;
      const answers = (port: string) =>
        fetch(`http://127.0.0.1:${port}/`, {
          signal: AbortSignal.timeout(5_000),
        }).then(
          async (response) => {
            await response.body?.cancel();
            return response.ok;
          },
          () => false,
        );
      const index = join(root, "release.json");
      await writeFile(index, "{");
      await expect(install(workspace)).rejects.toThrow(
        /exited 2:[\s\S]*release\.json is invalid/,
      );
      await writeFile(index, bootstrap);
      await expect(install(join(root, "missing"))).rejects.toThrow(
        /exited 2:[\s\S]*must be existing directories/,
      );
      await expect(install(workspace, "0.0.0.0")).rejects.toThrow(
        /exited 2:[\s\S]*--preview-host must be a private IPv4 address/,
      );
      await expect(
        install(workspace, "10.42.0.216", "example/quatilo"),
      ).rejects.toThrow(/exited 2:[\s\S]*release\.evidence is required/);
      expect(await readdir(root)).not.toContain("installation");
      const bin = join(root, "bin");
      const dockerCommand = join(bin, "docker");
      const wrapped = await stat(dockerCommand).then(
        () => true,
        () => false,
      );
      await mkdir(bin, { recursive: true });
      if (wrapped) await rename(dockerCommand, `${dockerCommand}.kept`);
      try {
        for (const [script, refusal] of [
          ["exit 1", /exited 2:[\s\S]*Docker does not answer/],
          [
            'case "$1" in version) echo 29.0.0 ;; *) exit 1 ;; esac',
            /exited 2:[\s\S]*session image [^ ]+ could not be downloaded/,
          ],
        ] as const) {
          await writeFile(dockerCommand, `#!/bin/sh\n${script}\n`, {
            mode: 0o700,
          });
          await expect(install(workspace)).rejects.toThrow(refusal);
          expect(await readdir(root)).not.toContain("installation");
        }
        await mkdir(data);
        await expect(install(workspace)).rejects.toThrow(
          /exited 2:[\s\S]*installation requires a new directory/,
        );
        await rm(data, { recursive: true });
      } finally {
        await rm(dockerCommand, { force: true });
        if (wrapped) await rename(`${dockerCommand}.kept`, dockerCommand);
      }
      const installed = await install(workspace);
      const firstAccount = installed.match(
        /Sign in as ([a-z0-9._-]+) with the password ([0-9a-f]{32})/,
      );
      expect(firstAccount?.[1]).toBe("ana");
      await signIn(studioPort, "ana", firstAccount?.[2]);
      await mkdir(secondRoot);
      await run(
        [
          join(root, "quatilo"),
          "install",
          "--data",
          secondData,
          "--workspace",
          workspace,
          "--credentials",
          credentials,
          "--port",
          secondStudioPort,
          "--web-port",
          secondWebPort,
          "--database-port",
          secondDatabasePort,
          "--dashboard-port",
          secondDashboardPort,
          "--no-studio-web",
          "--release-repository",
          "internal/quatilo",
        ],
        root,
      );
      const withoutWeb = await readInstallationSettings(secondData);
      if (!withoutWeb) throw new Error("missing settings without the web app");
      expect(withoutWeb.services.map(({ program }) => program)).toEqual([
        "studio",
        "runner",
        "orchestrator",
        "dashboard",
      ]);
      expect(withoutWeb.healthUrls).toEqual([
        `http://127.0.0.1:${secondDashboardPort}/`,
      ]);
      expect(withoutWeb.addresses).toEqual({
        "studio-web": { host: "127.0.0.1", port: Number(secondWebPort) },
      });
      const secondState = await files.readState(secondData);
      expect(
        await unitKnown(
          withoutWeb,
          `quatilo-${secondState?.id}-studio-web${withoutWeb.manager === "systemd" ? ".service" : ""}`,
        ),
      ).toBe(false);
      expect(await answers(secondWebPort)).toBe(false);
      const catalog = await fetch(
        `http://127.0.0.1:${secondStudioPort}/catalog`,
        { signal: AbortSignal.timeout(5_000) },
      );
      await catalog.body?.cancel();
      expect(catalog.status).toBe(401);
      await removeInstallation(secondRoot, secondData);
      const current = join(data, "current");
      const binary = join(current, "quatilo");
      const first = await realpath(current);
      const runnerConfig = join(data, "runner.json");
      const original = await readFile(runnerConfig, "utf8");
      const originalConfig = JSON.parse(original);
      expect(originalConfig).not.toHaveProperty("code");
      expect(originalConfig.previewHost).toBe("10.42.0.216");
      const runnerControl = createRunnerControl();
      const runnerPid = () => runnerControl.pid(join(data, "r.sock"));
      const firstPid = await runnerPid();
      expect(firstPid).toBeGreaterThan(0);
      const settings = await readInstallationSettings(data);
      if (!settings)
        throw new Error("missing disposable installation settings");
      const dashboardUrl = `http://127.0.0.1:${dashboardPort}`;
      const dashboardIsHealthy = async () => {
        const response = await fetch(`${dashboardUrl}/api/board`, {
          signal: AbortSignal.timeout(5_000),
        });
        expect(response.ok).toBe(true);
        expect(await response.json()).toMatchObject({
          db: { ok: true },
          facts: { ok: true },
          queue: { ok: true, data: { runFacts: null } },
          timeline: { ok: true },
          contents: { ok: true },
          readers: { ok: true },
        });
      };
      expect(settings.services.map(({ program }) => program)).toContain(
        "dashboard",
      );
      expect(settings.healthUrls).toContain(`${dashboardUrl}/`);
      await dashboardIsHealthy();
      expect(settings.repository).toBe("internal/quatilo");
      const otherServices = settings.services.filter(
        ({ program }) => program !== "runner",
      );
      const otherPids = async () =>
        Promise.all(
          ((await readInstallationSettings(data))?.services ?? [])
            .filter(({ program }) => program !== "runner")
            .map(async ({ unit }) => {
              const systemd = settings.manager === "systemd";
              const { code, output } = await runSupervisorCommand(
                systemd
                  ? [
                      "systemctl",
                      "--user",
                      "show",
                      unit,
                      "--property=MainPID",
                      "--value",
                    ]
                  : ["launchctl", "print", `${settings.domain}/${unit}`],
              );
              expect(code).toBe(0);
              const pid = Number(
                systemd
                  ? output.trim()
                  : output.match(/^\s+pid = (\d+)$/m)?.[1],
              );
              expect(pid).toBeGreaterThan(0);
              return [unit, pid] as const;
            }),
        ).then(Object.fromEntries);
      expect(otherServices).toHaveLength(4);
      const lifecycle = (...options: string[]) =>
        run([binary, ...options, "--data", data], root);
      const initialStatus = await lifecycle("status");
      expect(initialStatus).toContain(
        `release-${initial} (commit ${initial}, built 2026-12-14T12:00:00Z)`,
      );
      expect(initialStatus).toContain(`container quatilo-up-`);
      for (const service of settings.services)
        expect(initialStatus).toContain(service.unit);
      await lifecycle("logs", "studio", "--lines", "2");
      if (settings.manager === "launchd") {
        if (!settings.logRotation)
          throw new Error("missing log rotation agent");
        expect(initialStatus).toContain(settings.logRotation.unit);
        const log = join(data, "studio.err.log");
        const inode = (await stat(log)).ino;
        const writer = await open(log, "a");
        try {
          await writer.writeFile("x".repeat(10 * 1024 * 1024 + 1));
        } finally {
          await writer.close();
        }
        await lifecycle("logs", "--rotate");
        expect((await stat(`${log}.1`)).size).toBeGreaterThan(10 * 1024 * 1024);
        expect((await stat(log)).ino).toBe(inode);
        const badDefinition = join(root, "bad-rotation.plist");
        await writeFile(badDefinition, "not a plist");
        expect(
          await loadLogRotation({
            ...settings,
            logRotation: { ...settings.logRotation, definition: badDefinition },
          }),
        ).toBe(false);
      }
      const firstOtherPids = await otherPids();
      const dotenv = join(workspace, ".env");
      const configure = (...options: string[]) =>
        run([binary, "configure", "--data", data, ...options], root);
      expect(
        await configure("--release-repository", "example/quatilo"),
      ).toContain("Release repository: example/quatilo");
      expect(await readInstallationSettings(data)).toEqual({
        ...settings,
        repository: "example/quatilo",
      });
      expect(await runnerPid()).toBe(firstPid);
      expect(await otherPids()).toEqual(firstOtherPids);
      await writeFile(
        dotenv,
        `QUATILO_GITHUB_APP_ID=123\nQUATILO_GITHUB_INSTALLATION_ID=456\nQUATILO_GITHUB_PRIVATE_KEY_FILE=${join(root, "missing.pem")}\n`,
        { mode: 0o600 },
      );
      await expect(configure()).rejects.toThrow(
        /exited 2:[\s\S]*not a readable file/,
      );
      expect(JSON.parse(await readFile(runnerConfig, "utf8"))).toEqual(
        originalConfig,
      );
      expect(await runnerPid()).toBe(firstPid);
      await writeFile(dotenv, "QUATILO_GITHUB_TOKEN=synthetic-code-token\n");
      const invalid = JSON.stringify({ ...originalConfig, name: 12 });
      await writeFile(runnerConfig, invalid);
      await expect(configure()).rejects.toThrow(
        /exited 2:[\s\S]*configuration name/,
      );
      expect(await readFile(runnerConfig, "utf8")).toBe(invalid);
      expect(
        (await readdir(data)).filter((name) => name.startsWith("code-token")),
      ).toEqual([]);
      expect(await runnerPid()).toBe(firstPid);
      await writeFile(runnerConfig, original);
      expect(await configure()).toContain("Runner restarted");
      const tokenPid = await runnerPid();
      expect(tokenPid).toBeGreaterThan(0);
      expect(tokenPid).not.toBe(firstPid);
      expect(await otherPids()).toEqual(firstOtherPids);
      const tokenText = await readFile(runnerConfig, "utf8");
      const tokenConfig = JSON.parse(tokenText);
      const { code } = tokenConfig;
      expect(tokenConfig).toEqual({
        ...originalConfig,
        code: {
          tokenFile: code.tokenFile,
          cacheFolder: join(data, "code-cache"),
        },
      });
      expect(code.tokenFile).toMatch(/\/code-token-[0-9a-f]{32}$/);
      expect(await readFile(code.tokenFile, "utf8")).toBe(
        "synthetic-code-token",
      );
      expect((await stat(code.tokenFile)).mode & 0o777).toBe(0o600);
      expect((await stat(runnerConfig)).mode & 0o777).toBe(0o600);
      await rm(dotenv);
      await expect(configure("--preview-host", "127.0.0.1")).rejects.toThrow(
        /exited 2:[\s\S]*--preview-host must be a private IPv4 address/,
      );
      expect(await readFile(runnerConfig, "utf8")).toBe(tokenText);
      expect(await runnerPid()).toBe(tokenPid);
      expect(await configure("--preview-host", "172.20.1.15")).toContain(
        "Runner restarted",
      );
      const previewPid = await runnerPid();
      expect(previewPid).toBeGreaterThan(0);
      expect(previewPid).not.toBe(tokenPid);
      expect(await otherPids()).toEqual(firstOtherPids);
      const previewText = await readFile(runnerConfig, "utf8");
      expect(JSON.parse(previewText)).toEqual({
        ...tokenConfig,
        previewHost: "172.20.1.15",
      });
      await run(
        [binary, "user", "password", "ana", "--data", data],
        root,
        "synthetic-password\n",
      );
      await signIn(studioPort);
      const state = await files.readState(data);
      if (!state) throw new Error("missing disposable database state");
      await passwordHidden(data, state);
      const sql = postgres(databaseUrl(state, "superuser"));
      try {
        await dashboardIsHealthy();
        expect([
          ...(await sql`select distinct usename from pg_stat_activity
            where application_name = 'quatilo-dashboard'`),
        ]).toEqual([{ usename: "quatilo_dashboard" }]);
        const upgrade = (folder = root) =>
          run(
            [
              join(bundled, "quatilo"),
              "upgrade",
              "--data",
              data,
              "--from",
              folder,
            ],
            root,
          );
        const next = "b".repeat(40);
        await compileMigrations(root, join(bundled, "db-prepare"), false);
        await release(bundled, root, platform, next);
        await expect(upgrade()).rejects.toThrow(
          /exited 1:[\s\S]*release\.evidence is required/,
        );
        await configure("--release-repository", "internal/quatilo");
        const empty = join(root, "empty");
        await mkdir(empty);
        await expect(upgrade(empty)).rejects.toThrow(
          /exited 1:[\s\S]*refused: release\.json is missing or unreadable/,
        );
        const archive = join(root, archiveName(platform));
        await rename(archive, `${archive}.original`);
        await writeFile(archive, "altered archive");
        await expect(upgrade()).rejects.toThrow(
          /exited 1:[\s\S]*refused: release archive is invalid/,
        );
        await rename(`${archive}.original`, archive);
        expect(await realpath(current)).toBe(first);
        expect(
          (await readdir(data)).some((path) => path.startsWith("backup-")),
        ).toBe(false);
        await signIn(studioPort);
        await dashboardIsHealthy();
        expect(await readInstallationSettings(data)).toEqual(settings);
        await earlierContainer(data, state);
        await eventually(async () => {
          await signIn(studioPort);
          await dashboardIsHealthy();
          if (!(await runnerPid())) throw new Error("the Runner is not up");
        });
        expect(await upgrade()).toContain(`upgraded to ${next}`);
        await passwordHidden(data, state);
        expect(
          (
            await runSupervisorCommand([
              "docker",
              "container",
              "inspect",
              `${containerName(state)}-legacy`,
            ])
          ).code,
        ).not.toBe(0);
        expect((await readInstallationSettings(data))?.repository).toBe(
          "internal/quatilo",
        );
        const second = await realpath(current);
        expect(second).not.toBe(first);
        expect(await readFile(runnerConfig, "utf8")).toBe(previewText);
        expect(await readFile(code.tokenFile, "utf8")).toBe(
          "synthetic-code-token",
        );
        expect((await stat(code.tokenFile)).mode & 0o777).toBe(0o600);
        const upgradedPid = await runnerPid();
        expect(upgradedPid).toBeGreaterThan(0);
        expect(upgradedPid).not.toBe(previewPid);
        await signIn(studioPort);
        await dashboardIsHealthy();
        expect(
          (
            await sql`select to_regclass('quatilo.upgrade_proof') is not null as present`
          )[0]?.present,
        ).toBe(true);
        const web = settings.services.find(
          ({ program }) => program === "studio-web",
        );
        if (!web) throw new Error("the default installation has no web app");
        expect(await answers(webPort)).toBe(true);
        const beforeOff = await otherPids();
        const beforeOffRunner = await runnerPid();
        const byHand =
          settings.manager === "systemd"
            ? [["systemctl", "--user", "disable", "--now", web.unit]]
            : [
                ["launchctl", "bootout", `${settings.domain}/${web.unit}`],
                ["launchctl", "disable", `${settings.domain}/${web.unit}`],
              ];
        for (const argv of byHand)
          expect((await runSupervisorCommand(argv)).code).toBe(0);
        expect(await configure("--studio-web", "off")).toContain(
          "The Studio web app is off",
        );
        const offText = await readFile(join(data, "installation.json"), "utf8");
        const off = await readInstallationSettings(data);
        expect(off?.services.map(({ program }) => program)).toEqual(
          settings.services
            .map(({ program }) => program)
            .filter((program) => program !== "studio-web"),
        );
        expect(off?.healthUrls).toEqual([`${dashboardUrl}/`]);
        expect(off?.addresses).toEqual({
          "studio-web": { host: "127.0.0.1", port: Number(webPort) },
        });
        expect(await unitKnown(settings, web.unit)).toBe(false);
        expect(await answers(webPort)).toBe(false);
        const { [web.unit]: _, ...kept } = beforeOff;
        expect(await otherPids()).toEqual(kept);
        expect(await runnerPid()).toBe(beforeOffRunner);
        expect(await configure("--studio-web", "off")).toContain(
          "already off; nothing changed",
        );
        expect(await lifecycle("status")).toContain("Studio web app: off");
        await expect(lifecycle("logs", "studio-web")).rejects.toThrow(
          /exited 2:[\s\S]*The Studio web app is off/,
        );
        expect(await readFile(join(data, "installation.json"), "utf8")).toBe(
          offText,
        );
        const privateKeyFile = join(root, "app.pem");
        const { privateKey } = generateKeyPairSync("rsa", {
          modulusLength: 2048,
        });
        await writeFile(
          privateKeyFile,
          privateKey.export({ type: "pkcs8", format: "pem" }),
          { mode: 0o600 },
        );
        const githubApp = {
          appId: "123",
          installationId: "456",
          privateKeyFile,
        };
        await writeFile(
          dotenv,
          `QUATILO_GITHUB_APP_ID=123\nQUATILO_GITHUB_INSTALLATION_ID=456\nQUATILO_GITHUB_PRIVATE_KEY_FILE=${privateKeyFile}\n`,
          { mode: 0o600 },
        );
        const cacheFolder = join(data, "existing-cache");
        await mkdir(cacheFolder);
        await writeFile(
          runnerConfig,
          JSON.stringify({
            ...JSON.parse(previewText),
            code: { ...code, cacheFolder },
          }),
        );
        const upgradedOtherPids = await otherPids();
        expect(await configure()).toContain("Runner restarted");
        const configuredPid = await runnerPid();
        expect(configuredPid).toBeGreaterThan(0);
        expect(configuredPid).not.toBe(upgradedPid);
        expect(await otherPids()).toEqual(upgradedOtherPids);
        const configured = await readFile(runnerConfig, "utf8");
        expect(JSON.parse(configured)).toEqual({
          ...originalConfig,
          previewHost: "172.20.1.15",
          code: { app: githubApp, cacheFolder },
        });
        expect(await Bun.file(code.tokenFile).exists()).toBe(false);
        await rm(dotenv);
        await compileMigrations(root, join(bundled, "db-prepare"), true);
        await release(bundled, root, platform, "c".repeat(40));
        await expect(upgrade()).rejects.toThrow(
          /exited 1:[\s\S]*restored: database migration failed/,
        );
        expect(await realpath(current)).toBe(second);
        expect(await readFile(runnerConfig, "utf8")).toBe(configured);
        await signIn(studioPort);
        await passwordHidden(data, state);
        expect(
          (
            await sql`select to_regclass('quatilo.upgrade_interrupted') as name`
          )[0]?.name,
        ).toBeNull();
        const applied =
          await sql`select name from quatilo.schema_history where name like 'upgrade-proof-%'`;
        expect(applied.map(({ name }) => name)).toEqual(["upgrade-proof-001"]);
        const backups = (await readdir(data)).filter((path) =>
          path.startsWith("backup-"),
        );
        expect(backups).toHaveLength(2);
        for (const backup of backups) {
          const dump = Bun.file(join(data, backup, "database.dump"));
          const archive = Bun.spawn(
            ["docker", "exec", "-i", containerName(state), "pg_restore", "-l"],
            { stdin: dump, stdout: "pipe", stderr: "inherit" },
          );
          expect(await new Response(archive.stdout).text()).toContain(
            "TABLE DATA quatilo accounts",
          );
          expect(await archive.exited).toBe(0);
        }
        expect(await unitKnown(settings, web.unit)).toBe(false);
        expect(await answers(webPort)).toBe(false);
        expect(await readFile(join(data, "installation.json"), "utf8")).toBe(
          offText,
        );
        await compileMigrations(root, join(bundled, "db-prepare"), false);
        await release(bundled, root, platform, "d".repeat(40));
        expect(await upgrade()).toContain(`upgraded to ${"d".repeat(40)}`);
        await signIn(studioPort);
        expect(await unitKnown(settings, web.unit)).toBe(false);
        expect(await answers(webPort)).toBe(false);
        expect(await readFile(join(data, "installation.json"), "utf8")).toBe(
          offText,
        );
        const latest = join(data, "current", "quatilo");
        const configureLatest = (...options: string[]) =>
          run([latest, "configure", "--data", data, ...options], root);
        await expect(
          configureLatest("--studio-web", "on", "--web-port", studioPort),
        ).rejects.toThrow(/exited 2:[\s\S]*must differ/);
        await expect(
          configureLatest("--studio-web", "on", "--web-port", dashboardPort),
        ).rejects.toThrow(/exited 2:[\s\S]*must differ/);
        expect(await readFile(join(data, "installation.json"), "utf8")).toBe(
          offText,
        );
        expect(await configureLatest("--studio-web", "on")).toContain(
          `The Studio web app is on at http://127.0.0.1:${webPort}`,
        );
        expect(await answers(webPort)).toBe(true);
        expect(await unitKnown(settings, web.unit)).toBe(true);
        const onText = await readFile(join(data, "installation.json"), "utf8");
        expect(JSON.parse(onText).healthUrls.toSorted()).toEqual(
          settings.healthUrls.toSorted(),
        );
        expect(await configureLatest("--studio-web", "on")).toContain(
          "already on; nothing changed",
        );
        await expect(
          configureLatest("--studio-web", "on", "--web-port", secondWebPort),
        ).rejects.toThrow(/exited 2:[\s\S]*turn it off and on again/);
        expect(await readFile(join(data, "installation.json"), "utf8")).toBe(
          onText,
        );
      } finally {
        await sql.end();
      }
      const beforeUninstall = await readInstallationSettings(data);
      expect(await lifecycle("uninstall")).toContain(
        `the database volume ${containerName(state)}`,
      );
      expect(await lifecycle("uninstall")).toContain("Kept:");
      await expect(lifecycle("status")).rejects.toThrow(
        /exited 1:[\s\S]*does not exist/,
      );
      expect(await readInstallationSettings(data)).toEqual(beforeUninstall);
      expect(await realpath(current)).not.toBe(first);
      expect(await realpath(workspace)).toBe(workspace);
      expect(await realpath(credentials)).toBe(credentials);
      expect(
        (
          await runSupervisorCommand([
            "docker",
            "volume",
            "inspect",
            containerName(state),
          ])
        ).code,
      ).toBe(0);
    } finally {
      for (const listener of listeners) listener.stop(true);
      await removeInstallation(secondRoot, secondData).catch(() => {});
      await removeInstallation(root, data);
    }
  },
  300_000,
);
