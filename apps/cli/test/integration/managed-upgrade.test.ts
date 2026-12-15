import { expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  fingerprint,
  releasePrograms,
  schemaFiles,
} from "@quatilo/release-schema";
import { createFakeLocalControl } from "@quatilo/runner-control/testing";
import { files } from "../../src/adapters/files";
import { createReleaseStager } from "../../src/adapters/release-stager";
import { main } from "../../src/main";
import { createFakeReleaseSource } from "../../src/testing/release-source.fake";
import { createFakeRunnerControl } from "../../src/testing/runner-control.fake";

for (const { healthy, force, timeout, verified, channel } of [
  { healthy: true, force: false, timeout: false, verified: true },
  {
    healthy: true,
    force: false,
    timeout: false,
    verified: true,
    channel: "test" as const,
  },
  { healthy: false, force: false, timeout: false, verified: true },
  { healthy: false, force: true, timeout: false, verified: true },
  { healthy: false, force: false, timeout: true, verified: true },
  { healthy: true, force: false, timeout: false, verified: false },
]) {
  test(`the composed command ${!verified ? "refuses unverified bytes" : healthy ? "switches" : "rolls back"} a disposable installation (${force ? "force" : timeout ? "timeout" : "drain"}${channel ? `, --channel ${channel}` : ""})`, async () => {
    const base = await mkdtemp(join(tmpdir(), "quatilo-managed-"));
    const data = join(base, "data");
    const versions = join(data, "versions");
    const workspace = join(base, "workspace");
    const credentials = join(base, "credentials");
    const privateControl = join(data, "private");
    for (const path of [data, versions, workspace, credentials, privateControl])
      await mkdir(path, { mode: 0o700 });
    const canonicalData = await realpath(data);
    const controlPath = join(privateControl, "runner.sock");
    const runnerConfig = join(data, "runner.json");
    const runnerSettings = JSON.stringify({
      image: `synthetic/image@sha256:${"d".repeat(64)}`,
      runsFolder: "/synthetic/runs",
      credentialsFolder: credentials,
    });
    const state = JSON.stringify({
      version: 1,
      id: "a".repeat(12),
      workspace,
      credentials,
      port: 4310,
      databasePort: 55433,
      passwords: {
        superuser: "a".repeat(32),
        studio: "b".repeat(32),
        components: "c".repeat(32),
      },
    });
    await writeFile(runnerConfig, runnerSettings);
    await writeFile(join(data, "state.json"), state);
    await writeFile(join(workspace, "catalog.yaml"), "preserve workspace");
    await writeFile(join(credentials, "token"), "synthetic credential");
    const definition = join(base, "runner.service");
    await writeFile(definition, "synthetic unit");
    const settings = {
      version: 1,
      repository: "synthetic/quatilo",
      workspace,
      credentials,
      manager: "systemd",
      services: [
        {
          program: "runner",
          unit: "runner.service",
          definitionDigest: new Bun.CryptoHasher("sha256")
            .update("synthetic unit")
            .digest("hex"),
        },
      ],
      runnerConfig,
      runnerControl: controlPath,
      healthUrls: [],
      extraPaths: [],
    };
    await writeFile(join(data, "installation.json"), JSON.stringify(settings), {
      mode: 0o600,
    });
    const entries: Record<string, string> = Object.fromEntries([
      ...releasePrograms.map((name) => [name, "#!/bin/sh\nexit 0\n"]),
      ...schemaFiles.map((name) => [name, name]),
    ]);
    const archive = await new Bun.Archive(entries, {
      compress: "gzip",
    }).bytes();
    const digest = (value: string | Uint8Array) =>
      `sha256:${new Bun.CryptoHasher("sha256").update(value).digest("hex")}`;
    const schema = fingerprint(
      schemaFiles.map((file) => ({ file, text: file })),
    );
    const commit = "a".repeat(40);
    const timestamp = "2026-12-11T12:00:00Z";
    const hashes = Object.fromEntries(
      Object.entries(entries).map(([name, value]) => [name, digest(value)]),
    );
    const bundle = (
      platform: "darwin-arm64" | "linux-x64",
      commit: string,
    ) => ({
      archive: `quatilo-${platform}.tar.gz`,
      digest: digest(archive),
      manifest: { commit, timestamp, platform, schema, files: hashes },
    });
    const index = (commit: string) =>
      new TextEncoder().encode(
        JSON.stringify({
          commit,
          timestamp,
          bundles: {
            "darwin-arm64": bundle("darwin-arm64", commit),
            "linux-x64": bundle("linux-x64", commit),
          },
        }),
      );
    const release = {
      root: join(canonicalData, "versions"),
      repository: settings.repository,
      platform: "linux-x64" as const,
      commit,
      index: index(commit),
      evidence: new Uint8Array(),
      archive,
    };
    const previousCommit = "b".repeat(40);
    const previous = await createReleaseStager().stage({
      ...release,
      index: index(previousCommit),
      commit: previousCommit,
    });
    if (previous.kind !== "staged") throw new Error(previous.reason);
    await symlink(previous.folder, join(data, "current"));
    const server = createFakeLocalControl();
    const control = createFakeRunnerControl();
    let connections = 0;
    const databaseTrap = Bun.listen({
      hostname: "127.0.0.1",
      port: 0,
      socket: {
        open(socket) {
          connections++;
          socket.end();
        },
        data() {},
      },
    });
    const oldDatabaseUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = `postgresql://synthetic@127.0.0.1:${databaseTrap.port}/synthetic`;
    let drained = false;
    let running = true;
    let healthChecks = 0;
    let holds = 0;
    const messages: string[] = [];
    const listen = () =>
      server.listen(
        controlPath,
        (mode) => {
          if (mode === "hold") {
            holds++;
            if (!timeout || holds === 1) drained = true;
          }
        },
        () => (drained ? "drained" : "active"),
      );
    await listen();
    try {
      const fake = createFakeReleaseSource({
        ...release,
        archive: verified ? archive : new Uint8Array([99]),
      });
      const requests: unknown[] = [];
      const result = await main(
        [
          "upgrade",
          "--data",
          data,
          ...(force ? ["--force"] : []),
          ...(channel ? ["--channel", channel] : []),
        ],
        {
          platform: "linux-x64",
          source: {
            async latest(request) {
              requests.push({
                selection: request.selection,
                saved: JSON.parse(
                  await readFile(join(data, "installation.json"), "utf8"),
                ).channel,
              });
              return fake.latest(request);
            },
          },
          database: {
            migrate: async () => "ready",
            databaseMatches: async () => true,
          },
          control,
          report: (message) => messages.push(message),
          probe: async () => (healthChecks++ === 0 ? healthy : true),
          wait: async () => false,
          waitForHealth: async () => false,
          command: async (argv) => {
            if (argv[2] === "show" && argv.includes("--property=ExecStart"))
              return {
                code: 0,
                output: `ExecStart={ path=${canonicalData}/current/runner ; argv[]=${canonicalData}/current/runner serve --workspace ${workspace} --config ${runnerConfig} --control ${controlPath} ; ignore_errors=no ; }\nTriggeredBy=\n`,
              };
            if (argv[2] === "show" && argv.includes("--property=FragmentPath"))
              return {
                code: 0,
                output: `FragmentPath=${definition}\nDropInPaths=\n`,
              };
            if (argv[2] === "show")
              return {
                code: 0,
                output: `LoadState=loaded\nActiveState=${running ? "active" : "inactive"}\nMainPID=${running ? process.pid : 0}\n`,
              };
            if (argv[2] === "stop") {
              running = false;
              await server.close();
              return { code: 0, output: "" };
            }
            if (argv[2] === "start") {
              running = true;
              drained = false;
              await listen();
              return { code: 0, output: "" };
            }
            if (argv[2] === "enable" || argv[2] === "disable")
              return { code: 0, output: "" };
            return { code: 1, output: "" };
          },
        },
      );
      expect(result).toBe(verified && healthy ? 0 : 1);
      expect(requests).toEqual([
        {
          selection: { kind: "channel", channel: channel ?? "stable" },
          saved: channel === "test" ? "test" : undefined,
        },
      ]);
      expect(messages.at(-1)).toBe(
        !verified
          ? "refused: release archive is invalid"
          : healthy
            ? `upgraded to ${commit}`
            : timeout
              ? "blocked: rollback Runner timeout: candidate health failed"
              : "restored: candidate health failed",
      );
      const current = await realpath(join(data, "current"));
      expect(current === previous.folder).toBe(
        !verified || (!healthy && !timeout),
      );
      if (!verified) {
        expect(running).toBe(true);
        expect(holds).toBe(0);
      }
      expect(await readFile(join(workspace, "catalog.yaml"), "utf8")).toBe(
        "preserve workspace",
      );
      expect(await readFile(join(credentials, "token"), "utf8")).toBe(
        "synthetic credential",
      );
      expect(await readFile(runnerConfig, "utf8")).toBe(runnerSettings);
      expect(await readFile(join(data, "state.json"), "utf8")).toBe(state);
      expect(connections).toBe(0);
    } finally {
      if (oldDatabaseUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = oldDatabaseUrl;
      databaseTrap.stop(true);
      const journal = await files.readJournal(data);
      if (journal.kind === "journal" && journal.value.fenceToken)
        await control.fence(controlPath, {
          action: "release",
          token: journal.value.fenceToken,
        });
      await server.close();
      await rm(base, { recursive: true, force: true });
    }
  });
}

for (const { web, healthy, refuse } of [
  { web: false, healthy: true, refuse: true },
  { web: false, healthy: false, refuse: true },
  { web: true, healthy: true, refuse: true },
  { web: true, healthy: true, refuse: false },
]) {
  test(`the composed command ${web ? (refuse ? "validates the Studio web app when it is on" : "upgrades and restarts the Studio web app when it is on") : healthy ? "upgrades without the Studio web app when it is off, whose validator would refuse" : "rolls back without the Studio web app when it is off"}`, async () => {
    const base = await mkdtemp(join(tmpdir(), "quatilo-managed-web-"));
    const data = join(base, "data");
    const workspace = join(base, "workspace");
    const credentials = join(base, "credentials");
    for (const path of [data, join(data, "versions"), workspace, credentials])
      await mkdir(path, { mode: 0o700 });
    const root = await realpath(data);
    const controlPath = join(root, "r.sock");
    const runnerConfig = join(root, "runner.json");
    await writeFile(
      runnerConfig,
      JSON.stringify({
        image: `synthetic/image@sha256:${"d".repeat(64)}`,
        runsFolder: "/synthetic/runs",
        credentialsFolder: credentials,
      }),
    );
    await writeFile(
      join(root, "state.json"),
      JSON.stringify({
        version: 1,
        id: "a".repeat(12),
        workspace,
        credentials,
        port: 4310,
        databasePort: 55433,
        passwords: {
          superuser: "a".repeat(32),
          studio: "b".repeat(32),
          components: "c".repeat(32),
        },
      }),
    );
    await writeFile(join(workspace, "catalog.yaml"), "preserve workspace");
    const studioUrl = "http://127.0.0.1:4310";
    const args: Record<string, string> = {
      studio: `--workspace ${workspace} --port 4310`,
      runner: `--config ${runnerConfig} --workspace ${workspace} --control ${controlPath}`,
      "studio-web": `--studio ${studioUrl} --host 127.0.0.1 --port 4320 --workspace ${workspace}`,
      orchestrator: `--workspace ${workspace}`,
    };
    const programs = [
      "studio",
      "runner",
      ...(web ? ["studio-web"] : []),
      "orchestrator",
    ];
    const unitOf = (program: string) => `quatilo-a-${program}.service`;
    const services = await Promise.all(
      programs.map(async (program) => {
        const definition = join(base, unitOf(program));
        await writeFile(definition, `synthetic ${program} unit`);
        return {
          program,
          unit: unitOf(program),
          definitionDigest: new Bun.CryptoHasher("sha256")
            .update(`synthetic ${program} unit`)
            .digest("hex"),
        };
      }),
    );
    const settings = {
      version: 1,
      repository: "synthetic/quatilo",
      workspace,
      credentials,
      manager: "systemd",
      services,
      runnerConfig,
      runnerControl: controlPath,
      studioUrl,
      healthUrls: web ? ["http://127.0.0.1:4320/"] : [],
      extraPaths: [],
      addresses: { "studio-web": { host: "127.0.0.1", port: 4320 } },
    };
    const settingsText = JSON.stringify(settings);
    await writeFile(join(root, "installation.json"), settingsText, {
      mode: 0o600,
    });
    const entries: Record<string, string> = Object.fromEntries([
      ...releasePrograms.map((name) => [
        name,
        name === "studio-web" && refuse
          ? "#!/bin/sh\necho 'studio-web: candidate refuses this workspace' >&2\nexit 1\n"
          : "#!/bin/sh\nexit 0\n",
      ]),
      ...schemaFiles.map((name) => [name, name]),
    ]);
    const archive = await new Bun.Archive(entries, {
      compress: "gzip",
    }).bytes();
    const digest = (value: string | Uint8Array) =>
      `sha256:${new Bun.CryptoHasher("sha256").update(value).digest("hex")}`;
    const schema = fingerprint(
      schemaFiles.map((file) => ({ file, text: file })),
    );
    const timestamp = "2026-12-15T12:00:00Z";
    const hashes = Object.fromEntries(
      Object.entries(entries).map(([name, value]) => [name, digest(value)]),
    );
    const index = (commit: string) =>
      new TextEncoder().encode(
        JSON.stringify({
          commit,
          timestamp,
          bundles: Object.fromEntries(
            (["darwin-arm64", "linux-x64"] as const).map((platform) => [
              platform,
              {
                archive: `quatilo-${platform}.tar.gz`,
                digest: digest(archive),
                manifest: {
                  commit,
                  timestamp,
                  platform,
                  schema,
                  files: hashes,
                },
              },
            ]),
          ),
        }),
      );
    const commit = "a".repeat(40);
    const release = {
      root: join(root, "versions"),
      repository: settings.repository,
      platform: "linux-x64" as const,
      commit,
      index: index(commit),
      evidence: new Uint8Array(),
      archive,
    };
    const previous = await createReleaseStager().stage({
      ...release,
      index: index("b".repeat(40)),
      commit: "b".repeat(40),
    });
    if (previous.kind !== "staged") throw new Error(previous.reason);
    await symlink(previous.folder, join(root, "current"));
    const server = createFakeLocalControl();
    const control = createFakeRunnerControl();
    const running = new Map(programs.map((program) => [unitOf(program), true]));
    let drained = false;
    const listen = () =>
      server.listen(
        controlPath,
        (mode) => {
          if (mode === "hold") drained = true;
        },
        () => (drained ? "drained" : "active"),
      );
    await listen();
    const commands: string[][] = [];
    const messages: string[] = [];
    let probes = 0;
    try {
      const result = await main(["upgrade", "--data", data], {
        platform: "linux-x64",
        source: createFakeReleaseSource(release),
        database: {
          migrate: async () => "ready",
          databaseMatches: async () => true,
        },
        control,
        report: (message) => messages.push(message),
        probe: async () => (probes++ === 0 ? healthy : true),
        wait: async () => false,
        waitForHealth: async () => false,
        command: async (argv) => {
          commands.push([...argv]);
          const unit = argv[3] ?? "";
          const program = unit
            .replace(/^quatilo-a-/, "")
            .replace(/\.service$/, "");
          if (!running.has(unit)) return { code: 1, output: "" };
          if (argv[2] === "show" && argv.includes("--property=ExecStart"))
            return {
              code: 0,
              output: `ExecStart={ path=${root}/current/${program} ; argv[]=${root}/current/${program} serve ${args[program]} ; ignore_errors=no ; }\nTriggeredBy=\n`,
            };
          if (argv[2] === "show" && argv.includes("--property=FragmentPath"))
            return {
              code: 0,
              output: `FragmentPath=${join(base, unit)}\nDropInPaths=\n`,
            };
          if (argv[2] === "show")
            return {
              code: 0,
              output: `LoadState=loaded\nActiveState=${running.get(unit) ? "active" : "inactive"}\nMainPID=${running.get(unit) ? process.pid : 0}\n`,
            };
          if (argv[2] === "stop") {
            running.set(unit, false);
            if (program === "runner") await server.close();
            return { code: 0, output: "" };
          }
          if (argv[2] === "start") {
            running.set(unit, true);
            if (program === "runner") {
              drained = false;
              await listen();
            }
            return { code: 0, output: "" };
          }
          if (argv[2] === "enable" || argv[2] === "disable")
            return { code: 0, output: "" };
          return { code: 1, output: "" };
        },
      });
      const refused = web && refuse;
      expect(messages.at(-1)).toBe(
        refused
          ? "refused: studio-web: candidate refuses this workspace"
          : healthy
            ? `upgraded to ${commit}`
            : "restored: candidate health failed",
      );
      expect(result).toBe(!refused && healthy ? 0 : 1);
      expect(commands.some((argv) => argv.includes(unitOf("studio-web")))).toBe(
        web,
      );
      if (!refused)
        for (const action of ["stop", "start"])
          expect(
            [
              ...new Set(
                commands
                  .filter((argv) => argv[2] === action)
                  .map((argv) => argv[3]),
              ),
            ].toSorted(),
          ).toEqual(programs.map(unitOf).toSorted());
      else expect(commands.some((argv) => argv[2] === "stop")).toBe(false);
      expect([...running.values()].every(Boolean)).toBe(true);
      expect(await readFile(join(root, "installation.json"), "utf8")).toBe(
        settingsText,
      );
      expect((await realpath(join(root, "current"))) === previous.folder).toBe(
        refused || !healthy,
      );
    } finally {
      const journal = await files.readJournal(root);
      if (journal.kind === "journal" && journal.value.fenceToken)
        await control.fence(controlPath, {
          action: "release",
          token: journal.value.fenceToken,
        });
      await server.close();
      await rm(base, { recursive: true, force: true });
    }
  });
}
