// The real machine adapter on the real disk, reading systemd's folders and the
// macOS settings from a disposable folder laid out as each scenario says.
import { afterAll } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMachine } from "../../src/adapters/machine.ts";
import { machineContract } from "../../src/testing/machine.contract.ts";

const roots: string[] = [];
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

machineContract("disk", async (scenario) => {
  const root = mkdtempSync(join(tmpdir(), "quatilo-machine-"));
  roots.push(root);
  const systemdRuntime = join(root, "run-systemd");
  const lingerFolder = join(root, "linger");
  const home = join(root, "home");
  if (scenario.systemd) mkdirSync(systemdRuntime);
  mkdirSync(lingerFolder);
  for (const user of scenario.lingering)
    writeFileSync(join(lingerFolder, user), "");
  if (scenario.dockerDesktop) {
    const group = join(home, "Library/Group Containers/group.com.docker");
    mkdirSync(group, { recursive: true });
    writeFileSync(
      join(group, "settings-store.json"),
      JSON.stringify({ AutoStart: true }),
    );
  }
  if (scenario.colima) {
    const agents = join(home, "Library/LaunchAgents");
    mkdirSync(agents, { recursive: true });
    writeFileSync(join(agents, "homebrew.mxcl.colima.plist"), "");
  }
  return {
    machine: createMachine({ systemdRuntime, lingerFolder, home }),
    folder: root,
  };
});
