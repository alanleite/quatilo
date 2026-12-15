import { expect, test } from "bun:test";
import {
  chmod,
  mkdtemp,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { files } from "../../src/adapters/files";
import {
  readInstallationSettings,
  readInstallationView,
  writeInstallationSettings,
} from "../../src/adapters/installation-settings";
import type { InstallationSettings } from "../../src/domain/installation-settings";
import { sampleState } from "../../src/testing/files.contract";

test("installation settings must be private, well formed and not a link", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-settings-"));
  const path = join(root, "installation.json");
  const settings = {
    version: 1,
    repository: "example/quatilo",
    workspace: "/workspace",
    credentials: "/credentials",
    manager: "systemd",
    services: [{ program: "runner", unit: "runner.service" }],
    runnerConfig: "/data/runner.json",
    runnerControl: "/data/private/control",
    healthUrls: [],
    extraPaths: [],
  } satisfies InstallationSettings;
  try {
    await writeFile(path, JSON.stringify(settings), { mode: 0o600 });
    expect(await readInstallationSettings(root)).toEqual(settings);
    await chmod(path, 0o644);
    expect(await readInstallationSettings(root)).toBeNull();
    await rm(path);
    const target = join(root, "target");
    await writeFile(target, JSON.stringify(settings), { mode: 0o600 });
    await symlink(target, path);
    expect(await readInstallationSettings(root)).toBeNull();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("the installation view follows the recorded services and refuses what it cannot read", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-view-"));
  const settings = {
    version: 1,
    repository: "example/quatilo",
    workspace: "/workspace",
    credentials: "/credentials",
    manager: "systemd",
    services: [
      { program: "studio", unit: "studio.service" },
      { program: "runner", unit: "runner.service" },
      { program: "orchestrator", unit: "orchestrator.service" },
    ],
    runnerConfig: "/data/runner.json",
    runnerControl: "/data/private/control",
    healthUrls: [],
    extraPaths: [],
  } satisfies InstallationSettings;
  try {
    expect(await readInstallationView(root)).toEqual({ kind: "none" });
    const path = join(root, "installation.json");
    await writeFile(path, JSON.stringify(settings), { mode: 0o600 });
    expect(await readInstallationView(root)).toEqual({ kind: "invalid" });
    await files.writeState(root, { ...sampleState, port: 5310 });
    expect(await readInstallationView(root)).toEqual({
      kind: "installation",
      workspace: "/workspace",
      credentials: "/credentials",
      services: ["studio", "runner", "orchestrator"],
      ports: { studio: 5310, database: 55433, web: null },
    });
    const write = (value: unknown) =>
      writeFile(path, JSON.stringify(value), { mode: 0o600 });
    const withWeb = {
      ...settings,
      services: [
        ...settings.services,
        { program: "studio-web", unit: "studio-web.service" },
      ],
      studioUrl: "http://127.0.0.1:5310",
      healthUrls: ["http://127.0.0.1:5320/"],
    };
    await write(withWeb);
    expect(await readInstallationView(root)).toMatchObject({
      services: ["studio", "runner", "orchestrator", "studio-web"],
      ports: { studio: 5310, database: 55433, web: 5320 },
    });
    await write({
      ...withWeb,
      healthUrls: ["http://127.0.0.1:5320/"],
      addresses: { "studio-web": { host: "0.0.0.0", port: 5320 } },
    });
    expect(await readInstallationView(root)).toMatchObject({
      ports: { web: 5320 },
    });
    await write({
      ...settings,
      studioUrl: "http://127.0.0.1:5310",
      addresses: { "studio-web": { host: "127.0.0.1", port: 5320 } },
    });
    expect(await readInstallationView(root)).toMatchObject({
      services: ["studio", "runner", "orchestrator"],
      ports: { web: null },
    });
    await chmod(root, 0o000);
    expect(await readInstallationView(root)).toEqual({ kind: "invalid" });
  } finally {
    await chmod(root, 0o700);
    await rm(root, { recursive: true, force: true });
  }
});

test("settings are replaced atomically and privately, and invalid ones never replace them", async () => {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "quatilo-settings-")),
  );
  const path = join(root, "installation.json");
  const settings = {
    version: 1,
    repository: "example/quatilo",
    workspace: "/workspace",
    credentials: "/credentials",
    manager: "systemd",
    services: [{ program: "runner", unit: "runner.service" }],
    runnerConfig: "/data/runner.json",
    runnerControl: "/data/private/control",
    healthUrls: [],
    extraPaths: [],
  } satisfies InstallationSettings;
  try {
    await chmod(root, 0o700);
    await writeFile(path, JSON.stringify(settings), { mode: 0o600 });
    const next = {
      ...settings,
      addresses: { "studio-web": { host: "::", port: 4320 } },
    } satisfies InstallationSettings;
    await writeInstallationSettings(root, next);
    expect(await readInstallationSettings(root)).toEqual(next);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(await readdir(root)).toEqual(["installation.json"]);
    await expect(
      writeInstallationSettings(root, {
        ...next,
        healthUrls: ["http://192.0.2.10/"],
      }),
    ).rejects.toThrow();
    expect(await readInstallationSettings(root)).toEqual(next);
    await chmod(root, 0o755);
    await expect(writeInstallationSettings(root, settings)).rejects.toThrow();
    await chmod(root, 0o700);
    expect(await readInstallationSettings(root)).toEqual(next);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
