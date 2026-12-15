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

// An installation written before the Studio web app could be turned off
// (f88886a): installation.json lists the web app and keeps no address, and the
// operator disabled its unit by hand. `upgrade --studio-web off` must never
// start it: not while it upgrades, not when it rolls back.
for (const healthy of [true, false]) {
  test(`upgrade --studio-web off ${healthy ? "upgrades" : "rolls back"} an installation that lists a disabled Studio web app without ever starting it`, async () => {
    const base = await mkdtemp(join(tmpdir(), "quatilo-web-off-"));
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
    const studioUrl = "http://127.0.0.1:4310";
    const args: Record<string, string> = {
      studio: `--workspace ${workspace} --port 4310`,
      runner: `--config ${runnerConfig} --workspace ${workspace} --control ${controlPath}`,
      "studio-web": `--studio ${studioUrl} --host 127.0.0.1 --port 4390 --workspace ${workspace}`,
      orchestrator: `--workspace ${workspace}`,
    };
    const programs = ["studio", "runner", "studio-web", "orchestrator"];
    const unitOf = (program: string) => `quatilo-a-${program}.service`;
    const web = unitOf("studio-web");
    const services = await Promise.all(
      programs.map(async (program) => {
        await writeFile(join(base, unitOf(program)), `synthetic ${program}`);
        return {
          program,
          unit: unitOf(program),
          definitionDigest: new Bun.CryptoHasher("sha256")
            .update(`synthetic ${program}`)
            .digest("hex"),
        };
      }),
    );
    // The shape f88886a writes: no addresses, the web app's health URL listed.
    await writeFile(
      join(root, "installation.json"),
      JSON.stringify({
        version: 1,
        repository: "synthetic/quatilo",
        workspace,
        credentials,
        manager: "systemd",
        services,
        runnerConfig,
        runnerControl: controlPath,
        studioUrl,
        healthUrls: ["http://127.0.0.1:4390/"],
        extraPaths: [],
      }),
      { mode: 0o600 },
    );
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
      repository: "synthetic/quatilo",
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
    // A user systemd: every unit runs and starts at login except the web app.
    const active = new Map(
      programs.map((program) => [unitOf(program), program !== "studio-web"]),
    );
    const enabled = new Map(active);
    const loaded = new Set(programs.map(unitOf));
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
    const webSeen: string[] = [];
    const removed: string[] = [];
    const messages: string[] = [];
    const candidateSelected = async () =>
      (await realpath(join(root, "current"))) !== previous.folder;
    try {
      const result = await main(
        ["upgrade", "--data", data, "--studio-web", "off"],
        {
          platform: "linux-x64",
          source: createFakeReleaseSource(release),
          database: {
            migrate: async () => "ready",
            databaseMatches: async () => true,
          },
          control,
          report: (message) => messages.push(message),
          probe: async () => healthy || !(await candidateSelected()),
          wait: async () => false,
          waitForHealth: async () => false,
          removeDefinition: async (_settings, entry) => {
            removed.push(entry.unit);
            loaded.delete(entry.unit);
            return true;
          },
          command: async (argv) => {
            commands.push([...argv]);
            const [, , action = "", unit = ""] = argv;
            const program = unit
              .replace(/^quatilo-a-/, "")
              .replace(/\.service$/, "");
            try {
              if (!loaded.has(unit)) return { code: 1, output: "" };
              if (action === "show" && argv.includes("--property=ExecStart"))
                return {
                  code: 0,
                  output: `ExecStart={ path=${root}/current/${program} ; argv[]=${root}/current/${program} serve ${args[program]} ; ignore_errors=no ; }\nTriggeredBy=\n`,
                };
              if (action === "show" && argv.includes("--property=FragmentPath"))
                return {
                  code: 0,
                  output: `FragmentPath=${join(base, unit)}\nDropInPaths=\n`,
                };
              if (action === "show")
                return {
                  code: 0,
                  output: `LoadState=loaded\nActiveState=${active.get(unit) ? "active" : "inactive"}\nMainPID=${active.get(unit) ? process.pid : 0}\n`,
                };
              if (action === "stop") {
                active.set(unit, false);
                if (program === "runner") await server.close();
                return { code: 0, output: "" };
              }
              if (action === "start") {
                active.set(unit, true);
                if (program === "runner") {
                  drained = false;
                  await listen();
                }
                return { code: 0, output: "" };
              }
              if (action === "enable" || action === "disable") {
                enabled.set(unit, action === "enable");
                return { code: 0, output: "" };
              }
              return { code: 1, output: "" };
            } finally {
              webSeen.push(
                `${active.get(web) ? "active" : "inactive"} ${enabled.get(web) ? "enabled" : "disabled"}`,
              );
            }
          },
        },
      );
      // The web app never ran and never started at login, at any step.
      expect(webSeen.length).toBeGreaterThan(0);
      expect(new Set(webSeen)).toEqual(new Set(["inactive disabled"]));
      expect(
        commands.filter(
          (argv) =>
            argv.includes(web) &&
            !(argv[2] === "show" || argv[2] === "disable"),
        ),
      ).toEqual([]);
      expect(removed).toEqual([web]);
      expect(messages).toContain("The Studio web app is off");
      expect(messages.at(-1)).toBe(
        healthy ? `upgraded to ${commit}` : "restored: candidate health failed",
      );
      expect(result).toBe(healthy ? 0 : 1);
      expect(await candidateSelected()).toBe(healthy);
      // Every other service was stopped and started again, the previous
      // version's on rollback, and they all run.
      for (const action of ["stop", "start"])
        expect(
          [
            ...new Set(
              commands
                .filter((argv) => argv[2] === action)
                .map((argv) => argv[3]),
            ),
          ].toSorted(),
        ).toEqual(
          programs
            .filter((program) => program !== "studio-web")
            .map(unitOf)
            .toSorted(),
        );
      expect(
        programs
          .filter((program) => program !== "studio-web")
          .every((program) => active.get(unitOf(program))),
      ).toBe(true);
      const settings = JSON.parse(
        await readFile(join(root, "installation.json"), "utf8"),
      );
      expect(
        settings.services.map((entry: { program: string }) => entry.program),
      ).toEqual(["studio", "runner", "orchestrator"]);
      expect(settings.healthUrls).toEqual([]);
      expect(settings.addresses).toEqual({
        "studio-web": { host: "127.0.0.1", port: 4390 },
      });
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
