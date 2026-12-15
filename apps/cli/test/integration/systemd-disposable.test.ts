import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serviceDefinitionPaths } from "../../src/adapters/service-definitions";
import {
  createSupervisor,
  runSupervisorCommand,
  type SupervisorCommand,
} from "../../src/adapters/supervisor";
import { holdRunner } from "../../src/app/hold-runner";
import { logCommand } from "../../src/domain/lifecycle.ts";
import { createFakeRunnerControl } from "../../src/testing/runner-control.fake";

const hasColima = process.platform === "darwin" && Boolean(Bun.which("colima"));
let command: SupervisorCommand;
let sshFolder: string | undefined;

if (hasColima) {
  beforeAll(async () => {
    const config = await runSupervisorCommand(["colima", "ssh-config"]);
    const host = /^Host ([A-Za-z0-9][A-Za-z0-9_.-]*)$/m.exec(
      config.output,
    )?.[1];
    if (config.code !== 0 || !host)
      throw new Error("cannot read the Colima SSH configuration");
    sshFolder = await mkdtemp(join(tmpdir(), "quatilo-systemd-ssh-"));
    const file = join(sshFolder, "config");
    await writeFile(file, config.output, { mode: 0o600 });
    command = (args) =>
      runSupervisorCommand([
        "ssh",
        "-F",
        file,
        "-T",
        "-o",
        "BatchMode=yes",
        host,
        args.map((arg) => `'${arg.replaceAll("'", "'\\''")}'`).join(" "),
      ]);
  }, 30_000);
  afterAll(async () => {
    if (sshFolder) await rm(sshFolder, { recursive: true, force: true });
  });
}

async function writeGuestProgram(path: string, source: string) {
  const result = await command([
    "/bin/sh",
    "-c",
    `printf '%s\\n' "$1" > "$2"`,
    "systemd-fixture",
    source,
    path,
  ]);
  expect(result.code).toBe(0);
}

async function removeUnit(
  command: (args: readonly string[]) => Promise<{ code: number }>,
  unit: string,
) {
  await command(["systemctl", "--user", "stop", unit]);
  const state = await command(["systemctl", "--user", "is-active", unit]);
  if (state.code === 0)
    throw new Error(`disposable systemd job did not stop: ${unit}`);
}

// Colima's systemd reads its own disk, not the Mac's, so the unit removal of
// the ServiceManager contract runs only on a Linux host. Here the VM proves
// state reading, the logs command line and the refusal of a unit whose
// definition is not the recorded file.
test.skipIf(!hasColima)(
  "a disposable systemd user unit is observed, read by journalctl and not removed through a link",
  async () => {
    const directory = resolve(import.meta.dir, "../../../../.studio-test");
    await mkdir(directory, { recursive: true });
    const root = await mkdtemp(join(directory, "systemd-lifecycle-"));
    const name = `quatilo-test-${crypto.randomUUID()}.service`;
    const definition = join(root, name);
    const unit = { name, definition };
    const text =
      "[Service]\nType=exec\nExecStart=/bin/sh -c 'echo synthetic-lifecycle; exec /bin/sleep 600'\n[Install]\nWantedBy=default.target\n";
    await writeFile(definition, text, { mode: 0o600 });
    const manager = createSupervisor({
      manager: "systemd",
      services: [unit],
      control: createFakeRunnerControl(),
      holdRunner,
      report: () => {},
      probe: async () => true,
      verifyDefinitions: async () => true,
      command,
      definitionPath: () => definition,
      persistent: true,
    });
    try {
      expect(
        (await command(["systemctl", "--user", "link", definition])).code,
      ).toBe(0);
      expect((await command(["systemctl", "--user", "start", name])).code).toBe(
        0,
      );
      expect((await manager.state(unit)).kind).toBe("running");
      const args = logCommand({
        manager: "systemd",
        unit: name,
        files: [],
        lines: 5,
        follow: false,
      });
      const uid = (await command(["id", "-u"])).output.trim();
      expect(uid).toMatch(/^[0-9]+$/);
      const deadline = performance.now() + 5_000;
      let output = "";
      do {
        const own = await command(args);
        if (own.code === 0) {
          output = own.output;
        } else {
          // Colima's user has a uid below 1000, so journald keeps its
          // entries in the system journal, which that user cannot read.
          // Root then checks the fields --user-unit selects: the user
          // unit and the calling user's uid.
          const entries = await command([
            "sudo",
            "-n",
            "journalctl",
            `_SYSTEMD_USER_UNIT=${name}`,
            `_UID=${uid}`,
            "--lines",
            "5",
            "--no-pager",
          ]);
          expect(entries.code).toBe(0);
          output = entries.output;
        }
        if (output.includes("synthetic-lifecycle")) break;
        await Bun.sleep(100);
      } while (performance.now() < deadline);
      expect(output).toContain("synthetic-lifecycle");
      const digest = new Bun.CryptoHasher("sha256").update(text).digest("hex");
      expect(await manager.remove(unit, digest)).toBe(false);
      expect((await manager.state(unit)).kind).toBe("running");
      expect(
        (await command(["systemctl", "--user", "disable", "--now", name])).code,
      ).toBe(0);
      await rm(definition);
      expect(
        (await command(["systemctl", "--user", "daemon-reload"])).code,
      ).toBe(0);
      expect(await manager.state(unit)).toEqual({ kind: "missing" });
    } finally {
      await command(["systemctl", "--user", "disable", "--now", name]);
      await rm(root, { recursive: true, force: true });
      await command(["systemctl", "--user", "daemon-reload"]);
    }
  },
  30_000,
);

test.skipIf(!hasColima)(
  "a disposable transient systemd unit is refused when it cannot be restarted",
  async () => {
    const unit = `quatilo-test-${crypto.randomUUID()}.service`;
    try {
      expect(
        (
          await command([
            "systemd-run",
            "--user",
            `--unit=${unit}`,
            "--property=Restart=always",
            "/bin/sleep",
            "600",
          ])
        ).code,
      ).toBe(0);
      const paths = await serviceDefinitionPaths({
        manager: "systemd",
        components: [{ unit: { name: unit }, program: "studio" }],
        command,
      });
      expect(paths).toBeNull();
      const supervisor = createSupervisor({
        manager: "systemd",
        services: [{ name: unit }],
        control: createFakeRunnerControl(),
        holdRunner,
        report: () => {},
        probe: async () => true,
        verifyDefinitions: async () => paths !== null,
        command,
      });
      expect(
        await supervisor.stopRunner({
          force: false,
          rollback: false,
          fenceToken: "a".repeat(64),
        }),
      ).toBe("failed");
      expect(
        (await command(["systemctl", "--user", "is-active", unit])).code,
      ).toBe(0);
    } finally {
      await removeUnit(command, unit);
    }
  },
  30_000,
);

test.skipIf(!hasColima).each([
  ["failed", "no"],
  ["activating", "on-failure"],
])(
  "a %s systemd candidate permits stopping and restarting the prior service",
  async (state, restart) => {
    const unit = `quatilo-test-${crypto.randomUUID()}.service`;
    const home = (await command(["printenv", "HOME"])).output.trim();
    expect(home).toMatch(/^\/[A-Za-z0-9_./-]+$/);
    const dir = resolve(import.meta.dir, "../../../../.studio-test");
    await mkdir(dir, { recursive: true });
    const scratch = await mkdtemp(join(dir, "systemd-failure-"));
    const definition = join(home, ".config/systemd/user", unit);
    const program = join(scratch, "service.sh");
    const fixture = join(scratch, unit);
    const supervisor = createSupervisor({
      manager: "systemd",
      services: [{ name: unit }],
      control: createFakeRunnerControl(),
      holdRunner,
      report: () => {},
      probe: async () => true,
      verifyDefinitions: async () => true,
      command,
      persistent: true,
    });
    try {
      await writeGuestProgram(program, "exit 1");
      await writeFile(
        fixture,
        `[Service]\nType=exec\nExecStart=/bin/sh ${program}\nRestart=${restart}\nRestartSec=60\n[Install]\nWantedBy=default.target\n`,
      );
      expect(
        (await command(["install", "-D", "-m", "600", fixture, definition]))
          .code,
      ).toBe(0);
      expect(
        (await command(["systemctl", "--user", "daemon-reload"])).code,
      ).toBe(0);
      await command(["systemctl", "--user", "enable", "--now", unit]);
      const deadline = performance.now() + 5000;
      let observed = "";
      do {
        observed = (
          await command([
            "systemctl",
            "--user",
            "show",
            unit,
            "-p",
            "ActiveState",
            "--value",
          ])
        ).output.trim();
        if (observed === state) break;
        await Bun.sleep(100);
      } while (performance.now() < deadline);
      expect(observed).toBe(state);
      expect(await supervisor.stopServices()).toBe(true);
      await writeGuestProgram(program, "exec /bin/sleep 600");
      expect(await supervisor.start()).toBe(true);
      expect(await supervisor.healthy()).toBe(true);
    } finally {
      await command(["systemctl", "--user", "disable", "--now", unit]);
      await command(["systemctl", "--user", "reset-failed", unit]);
      await command(["rm", "-f", definition]);
      await command(["systemctl", "--user", "daemon-reload"]);
      await rm(scratch, { recursive: true, force: true });
    }
  },
  30_000,
);

test.skipIf(!hasColima)(
  "a persistent disposable systemd unit is disabled while stopped and enabled on restart",
  async () => {
    const unit = `quatilo-test-${crypto.randomUUID()}.service`;
    const home = (await command(["printenv", "HOME"])).output.trim();
    expect(home).toMatch(/^\/[A-Za-z0-9_./-]+$/);
    const dir = resolve(import.meta.dir, "../../../../.studio-test");
    await mkdir(dir, { recursive: true });
    const scratch = await mkdtemp(join(dir, "systemd-release-"));
    const definition = join(home, ".config/systemd/user", unit);
    try {
      const fixture = join(scratch, unit);
      await writeFile(
        fixture,
        [
          "[Service]",
          "ExecStart=/bin/sleep 600",
          "Restart=always",
          "[Install]",
          "WantedBy=default.target",
          "",
        ].join("\n"),
      );
      expect(
        (await command(["install", "-D", "-m", "600", fixture, definition]))
          .code,
      ).toBe(0);
      expect(
        (await command(["systemctl", "--user", "daemon-reload"])).code,
      ).toBe(0);
      expect(
        (await command(["systemctl", "--user", "enable", "--now", unit])).code,
      ).toBe(0);
      const components = [{ unit: { name: unit }, program: "studio" as const }];
      const supervisor = createSupervisor({
        manager: "systemd",
        services: [{ name: unit }],
        control: createFakeRunnerControl(),
        holdRunner,
        report: () => {},
        probe: async () => true,
        verifyDefinitions: async () =>
          (
            await serviceDefinitionPaths({
              manager: "systemd",
              components,
              command,
            })
          )?.[0] === definition,
        command,
        persistent: true,
      });
      expect(
        await supervisor.stopRunner({
          force: false,
          rollback: false,
          fenceToken: "a".repeat(64),
        }),
      ).toBe("stopped");
      expect(await supervisor.stopServices()).toBe(true);
      expect(
        (
          await command(["systemctl", "--user", "is-enabled", unit])
        ).output.trim(),
      ).toBe("disabled");
      expect(
        (
          await command(["systemctl", "--user", "is-active", unit])
        ).output.trim(),
      ).toBe("inactive");
      expect(await supervisor.start()).toBe(true);
      expect(await supervisor.healthy()).toBe(true);
      expect(
        (
          await command(["systemctl", "--user", "is-enabled", unit])
        ).output.trim(),
      ).toBe("enabled");
    } finally {
      await removeUnit(command, unit);
      await command(["systemctl", "--user", "disable", unit]);
      await command(["rm", "-f", definition]);
      await command(["systemctl", "--user", "daemon-reload"]);
      await rm(scratch, { recursive: true, force: true });
    }
  },
  30_000,
);
