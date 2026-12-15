import { expect, test } from "bun:test";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("upgrade refuses a missing installation without starting or modifying services", async () => {
  const data = await mkdtemp(join(tmpdir(), "quatilo-upgrade-command-"));
  try {
    await writeFile(join(data, "keep"), "unchanged");
    const child = Bun.spawn(
      [
        "bun",
        "--no-env-file",
        resolve(import.meta.dir, "../../src/main.ts"),
        "upgrade",
        "--data",
        data,
      ],
      { env: { PATH: process.env.PATH ?? "" }, stdout: "pipe", stderr: "pipe" },
    );
    const error = await new Response(child.stderr).text();
    expect(await child.exited).toBe(2);
    expect(error).toContain(
      "installation.json is missing, invalid or not private",
    );
    expect((await readdir(data)).toSorted()).toEqual(["keep"]);
  } finally {
    await rm(data, { recursive: true, force: true });
  }
});

test("upgrade refuses the wrong service manager before making any change", async () => {
  const data = await mkdtemp(join(tmpdir(), "quatilo-upgrade-command-"));
  const manager = process.platform === "darwin" ? "systemd" : "launchd";
  const settings = {
    version: 1,
    repository: "example/quatilo",
    workspace: "/workspace",
    credentials: "/credentials",
    manager,
    ...(manager === "launchd" ? { domain: "user/1" } : {}),
    services: [
      {
        program: "studio",
        unit: manager === "launchd" ? "dev.quatilo.studio" : "studio.service",
        ...(manager === "launchd"
          ? { definition: "/private/studio.plist" }
          : {}),
      },
    ],
    healthUrls: [],
    extraPaths: [],
  };
  try {
    await writeFile(join(data, "installation.json"), JSON.stringify(settings), {
      mode: 0o600,
    });
    const child = Bun.spawn(
      [
        "bun",
        "--no-env-file",
        resolve(import.meta.dir, "../../src/main.ts"),
        "upgrade",
        "--data",
        data,
      ],
      { env: { PATH: process.env.PATH ?? "" }, stdout: "pipe", stderr: "pipe" },
    );
    const error = await new Response(child.stderr).text();
    expect(await child.exited).toBe(2);
    expect(error).toContain("service manager or platform is unsupported");
    expect((await readdir(data)).toSorted()).toEqual(["installation.json"]);
  } finally {
    await rm(data, { recursive: true, force: true });
  }
});

test("--channel is recorded before the upgrade looks for a release, and stable removes it", async () => {
  const data = await mkdtemp(join(tmpdir(), "quatilo-upgrade-command-"));
  const manager = process.platform === "darwin" ? "systemd" : "launchd";
  const settings = {
    version: 1,
    repository: "example/quatilo",
    workspace: "/workspace",
    credentials: "/credentials",
    manager,
    ...(manager === "launchd" ? { domain: "user/1" } : {}),
    services: [
      {
        program: "studio",
        unit: manager === "launchd" ? "dev.quatilo.studio" : "studio.service",
        ...(manager === "launchd"
          ? { definition: "/private/studio.plist" }
          : {}),
      },
    ],
    healthUrls: [],
    extraPaths: [],
  };
  const upgrade = async (...args: string[]) => {
    const child = Bun.spawn(
      [
        "bun",
        "--no-env-file",
        resolve(import.meta.dir, "../../src/main.ts"),
        "upgrade",
        "--data",
        data,
        ...args,
      ],
      { env: { PATH: process.env.PATH ?? "" }, stdout: "pipe", stderr: "pipe" },
    );
    const error = await new Response(child.stderr).text();
    return { code: await child.exited, error };
  };
  const saved = async () =>
    JSON.parse(await Bun.file(join(data, "installation.json")).text());
  try {
    await writeFile(join(data, "installation.json"), JSON.stringify(settings), {
      mode: 0o600,
    });
    const chosen = await upgrade("--channel", "test");
    expect(chosen.code).toBe(2);
    expect(chosen.error).toContain("Release channel: test");
    expect(chosen.error).toContain(
      "service manager or platform is unsupported",
    );
    expect(await saved()).toEqual({ ...settings, channel: "test" });
    const again = await upgrade();
    expect(again.error).not.toContain("Release channel");
    expect(await saved()).toEqual({ ...settings, channel: "test" });
    const exact = await upgrade("--version", "v0.1.0");
    expect(exact.error).not.toContain("Release channel");
    expect(await saved()).toEqual({ ...settings, channel: "test" });
    const stable = await upgrade("--channel", "stable");
    expect(stable.error).toContain("Release channel: stable");
    expect(await saved()).toEqual(settings);
  } finally {
    await rm(data, { recursive: true, force: true });
  }
});

test("--version prints the running version", async () => {
  const child = Bun.spawn(
    [
      "bun",
      "--no-env-file",
      resolve(import.meta.dir, "../../src/main.ts"),
      "--version",
    ],
    { env: { PATH: process.env.PATH ?? "" }, stdout: "pipe", stderr: "pipe" },
  );
  expect((await new Response(child.stdout).text()).trim()).toBe(
    "quatilo development build (source checkout)",
  );
  expect(await child.exited).toBe(0);
});
