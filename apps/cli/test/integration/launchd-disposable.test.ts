import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { logFilesOnDisk } from "../../src/adapters/log-files.ts";
import { createRunnerControl } from "../../src/adapters/runner-control";
import {
  createSupervisor,
  runSupervisorCommand,
} from "../../src/adapters/supervisor";
import { holdRunner } from "../../src/app/hold-runner";
import { createFakeRunnerControl } from "../../src/testing/runner-control.fake";

async function removeJob(target: string) {
  await runSupervisorCommand(["launchctl", "bootout", target]);
  for (let i = 0; i < 50; i++) {
    if (
      (await runSupervisorCommand(["launchctl", "print", target])).code === 113
    )
      return;
    await Bun.sleep(100);
  }
  throw new Error(`disposable launchd job did not stop: ${target}`);
}

test.skipIf(process.platform !== "darwin")(
  "launchd keeps appending at the start of a live log after rotation",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "quatilo-launchd-rotation-"));
    const domain = `gui/${process.getuid?.()}`;
    const label = `dev.quatilo.test.${crypto.randomUUID()}`;
    const target = `${domain}/${label}`;
    const definition = join(root, "service.plist");
    const log = join(root, "disposable.out.log");
    const waitForLog = async (read: () => Promise<boolean>) => {
      for (let attempt = 0; attempt < 100; attempt++) {
        if (await read().catch(() => false)) return true;
        await Bun.sleep(50);
      }
      return false;
    };
    try {
      await writeFile(
        definition,
        `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>/bin/sh</string><string>-c</string><string>while :; do echo entry; sleep 0.03; done</string></array>
<key>RunAtLoad</key><true/>
<key>StandardOutPath</key><string>${log}</string>
</dict></plist>`,
      );
      expect(
        (
          await runSupervisorCommand([
            "launchctl",
            "bootstrap",
            domain,
            definition,
          ])
        ).code,
      ).toBe(0);
      expect(await waitForLog(async () => (await stat(log)).size >= 60)).toBe(
        true,
      );
      const inode = (await stat(log)).ino;
      expect(await logFilesOnDisk.rotate(log, 24, 3)).toBe("rotated");
      expect(await waitForLog(async () => (await stat(log)).size >= 6)).toBe(
        true,
      );
      expect(await readFile(log, "utf8")).toMatch(/^(entry\n)+$/);
      expect((await stat(log)).ino).toBe(inode);
      expect((await stat(`${log}.1`)).size).toBeGreaterThanOrEqual(60);
    } finally {
      await removeJob(target);
      await rm(root, { recursive: true, force: true });
    }
  },
  30_000,
);

test.skipIf(process.platform !== "darwin")(
  "a disposable launchd job stops and starts without touching existing services",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "quatilo-launchd-test-"));
    const domain = `gui/${process.getuid?.()}`;
    const label = `dev.quatilo.test.${crypto.randomUUID()}`;
    const definition = join(root, "service.plist");
    const target = `${domain}/${label}`;
    await writeFile(
      definition,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>/bin/sleep</string><string>600</string></array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
</dict></plist>`,
    );
    try {
      expect(
        (
          await runSupervisorCommand([
            "launchctl",
            "bootstrap",
            domain,
            definition,
          ])
        ).code,
      ).toBe(0);
      const supervisor = createSupervisor({
        manager: "launchd",
        domain,
        services: [{ name: label, definition }],
        control: createFakeRunnerControl(),
        holdRunner,
        report: () => {},
        probe: async () => true,
        verifyDefinitions: async () => true,
      });
      let ready = false;
      for (let i = 0; i < 30; i++) {
        if (await supervisor.healthy()) {
          ready = true;
          break;
        }
        await Bun.sleep(100);
      }
      expect(ready).toBe(true);
      expect(
        await supervisor.stopRunner({
          force: false,
          rollback: false,
          fenceToken: "a".repeat(64),
        }),
      ).toBe("stopped");
      expect(await supervisor.stopServices()).toBe(true);
      expect(await supervisor.start()).toBe(true);
      expect(await supervisor.healthy()).toBe(true);
    } finally {
      await removeJob(target);
      await rm(root, { recursive: true, force: true });
    }
  },
  30_000,
);

test.skipIf(process.platform !== "darwin")(
  "a disposable KeepAlive Runner drains and stays stopped during launchd bootout",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "quatilo-launchd-runner-"));
    const domain = `gui/${process.getuid?.()}`;
    const label = `dev.quatilo.test.${crypto.randomUUID()}`;
    const definition = join(root, "runner.plist");
    const script = join(root, "runner.ts");
    const socket = join(root, "runner.sock");
    const target = `${domain}/${label}`;
    const module = resolve(
      import.meta.dir,
      "../../../../packages/runner-control/src/adapters/local-control.ts",
    );
    await writeFile(
      script,
      `
import { createLocalControl } from ${JSON.stringify(module)};
const control = createLocalControl();
let state = "active";
if (await control.listen(${JSON.stringify(socket)}, (mode) => { if (mode === "hold") state = "drained"; }, () => state) !== "listening") process.exit(2);
process.on("SIGTERM", async () => { await control.close(); process.exit(0); });
setInterval(() => {}, 1000);
`,
    );
    await writeFile(
      definition,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${process.execPath}</string><string>${script}</string></array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
</dict></plist>`,
    );
    const control = createRunnerControl();
    const token = "a".repeat(64);
    try {
      expect(
        (
          await runSupervisorCommand([
            "launchctl",
            "bootstrap",
            domain,
            definition,
          ])
        ).code,
      ).toBe(0);
      let pid: number | null = null;
      for (let i = 0; i < 50; i++) {
        pid = await control.pid(socket);
        if (pid !== null) break;
        await Bun.sleep(100);
      }
      expect(pid).not.toBeNull();
      const supervisor = createSupervisor({
        manager: "launchd",
        domain,
        runner: { unit: { name: label, definition }, control: socket },
        services: [],
        control,
        holdRunner,
        report: () => {},
        probe: async () => true,
        verifyDefinitions: async () => true,
      });
      expect(
        await supervisor.stopRunner({
          force: false,
          rollback: false,
          fenceToken: token,
        }),
      ).toBe("stopped");
      expect(await control.fence(socket, { action: "read" })).toBe("held");
      expect(
        (await runSupervisorCommand(["launchctl", "print", target])).code,
      ).toBe(113);
      expect(await supervisor.stopServices()).toBe(true);
      expect(await supervisor.start()).toBe(true);
      expect(await supervisor.healthy()).toBe(true);
    } finally {
      await removeJob(target);
      await control.fence(socket, { action: "release", token });
      await rm(root, { recursive: true, force: true });
    }
  },
  30_000,
);
