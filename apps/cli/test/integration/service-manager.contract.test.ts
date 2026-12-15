import { expect } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSupervisor,
  runSupervisorCommand,
} from "../../src/adapters/supervisor.ts";
import { holdRunner } from "../../src/app/hold-runner.ts";
import { createFakeRunnerControl } from "../../src/testing/runner-control.fake.ts";
import { serviceManagerContract } from "../../src/testing/service-manager.contract.ts";

const systemd = process.platform === "linux";
serviceManagerContract(systemd ? "systemd" : "launchd", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-service-manager-"));
  const domain = `gui/${process.getuid?.()}`;
  const name = `quatilo-test-${crypto.randomUUID()}${systemd ? ".service" : ""}`;
  const directory = systemd
    ? join(
        process.env.XDG_CONFIG_HOME || join(homedir(), ".config"),
        "systemd/user",
      )
    : root;
  const definition = join(directory, systemd ? name : `${name}.plist`);
  const unit = { name, definition };
  const text = systemd
    ? "[Service]\nType=exec\nExecStart=/bin/sleep 600\n[Install]\nWantedBy=default.target\n"
    : `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
       <key>Label</key><string>${name}</string>
       <key>ProgramArguments</key><array><string>/bin/sleep</string><string>600</string></array>
       <key>RunAtLoad</key><true/></dict></plist>`;
  await mkdir(directory, { mode: 0o700, recursive: true });
  await writeFile(definition, text, { flag: "wx", mode: 0o600 });
  const manager = createSupervisor({
    manager: systemd ? "systemd" : "launchd",
    domain,
    services: [unit],
    control: createFakeRunnerControl(),
    holdRunner,
    report: () => {},
    probe: async () => true,
    verifyDefinitions: async () => true,
    definitionPath: () => definition,
    persistent: true,
  });
  return {
    manager,
    unit,
    digest: new Bun.CryptoHasher("sha256").update(text).digest("hex"),
    async start() {
      if (systemd)
        expect(
          (await runSupervisorCommand(["systemctl", "--user", "daemon-reload"]))
            .code,
        ).toBe(0);
      expect(await manager.start()).toBe(true);
    },
    async cleanup() {
      await runSupervisorCommand(
        systemd
          ? ["systemctl", "--user", "disable", "--now", name]
          : ["launchctl", "bootout", `${domain}/${name}`],
      );
      await rm(definition, { force: true });
      if (systemd)
        await runSupervisorCommand(["systemctl", "--user", "daemon-reload"]);
      await rm(root, { recursive: true, force: true });
    },
  };
});
