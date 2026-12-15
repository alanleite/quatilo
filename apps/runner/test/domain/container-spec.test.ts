import { describe, expect, test } from "bun:test";
import { validateConfig } from "../../src/domain/config.ts";
import { containerSpec } from "../../src/domain/container-spec.ts";

const config = validateConfig({
  image: `img@sha256:${"a".repeat(64)}`,
  runsFolder: "/r",
  credentialsFolder: "/secrets/ai",
  memoryMiB: 1024,
  cpus: 1.5,
  processLimit: 128,
});

const build = (runFolder = "/r/run-1-1", workspace = "/ws") => {
  if ("kind" in config) throw new Error("config");
  return containerSpec({
    run: { runId: "run-1", attempt: 1 },
    owner: { name: "runner-a", instance: "inst-1", command: "serve" },
    config,
    runFolder,
    workspace,
    serverPassword: "a-password-of-24-chars!!",
    user: { uid: 1000, gid: 1001 },
    opencodeConfig: { provider: {} },
  });
};

describe("containerSpec", () => {
  test("preview requires the request and config; only the declared ports are carried", () => {
    if ("kind" in config) throw new Error("config");
    const input = {
      run: { runId: "run-1", attempt: 1 },
      owner: {
        name: "runner-a",
        instance: "inst-1",
        command: "serve" as const,
      },
      config: { ...config, previewHost: "10.42.0.216" },
      runFolder: "/r/run-1-1",
      workspace: "/ws",
      serverPassword: "a-password-of-24-chars!!",
      user: { uid: 1000, gid: 1001 },
    };
    expect(containerSpec(input)).not.toHaveProperty("preview");
    expect(containerSpec({ ...input, preview: [3000, 5173] })).toMatchObject({
      preview: { host: "10.42.0.216", ports: [3000, 5173] },
    });
  });
  test("mounts exactly the page's folder layout, read-only except the output", () => {
    const spec = build();
    expect(spec.mounts).toEqual([
      {
        source: "/r/run-1-1/versions",
        target: "/run/versions",
        readOnly: true,
      },
      { source: "/ws", target: "/run/workspace", readOnly: true },
      {
        source: "/r/run-1-1/input/input.json",
        target: "/run/input/input.json",
        readOnly: true,
      },
      { source: "/r/run-1-1/output", target: "/run/output", readOnly: false },
      {
        source: "/secrets/ai",
        target: "/run/secrets/ai-providers",
        readOnly: true,
      },
    ]);
  });

  test("hardens the container with limits from the configuration only", () => {
    const spec = build();
    expect(spec.readOnlyRoot).toBe(true);
    expect(spec.capDrop).toBe("ALL");
    expect(spec.noNewPrivileges).toBe(true);
    expect(spec.tmpfs).toEqual(["/tmp"]);
    expect(spec.user).toBe("1000:1001");
    expect([spec.cpus, spec.memoryMiB, spec.processLimit]).toEqual([
      1.5, 1024, 128,
    ]);
    expect(spec.name).toBe("quatilo-run-run-1-1");
    expect(spec.labels).toEqual({
      "quatilo.runner": "runner-a",
      "quatilo.runner.instance": "inst-1",
      "quatilo.runner.command": "serve",
      "quatilo.run": "run-1-1",
    });
    expect(spec.image).toBe(`img@sha256:${"a".repeat(64)}`);
  });

  test("passes the server password and the OpenCode configuration as environment variables", () => {
    const spec = build();
    expect(spec.plainEnv).toEqual({ HOME: "/tmp/home" });
    expect(spec.env).toEqual({
      OPENCODE_SERVER_PASSWORD: "a-password-of-24-chars!!",
      OPENCODE_CONFIG_CONTENT: '{"provider":{}}',
    });
  });

  test("a path with a comma or a relative path is a defect, since the command refuses them first", () => {
    expect(() => build("/r/a,readonly=false")).toThrow(/comma/);
    expect(() => build("/r/run-1-1", "ws")).toThrow(/absolute/);
  });
});

describe("containerSpec for a code run (spec 015)", () => {
  const code = () => {
    if ("kind" in config) throw new Error("config");
    return containerSpec({
      run: { runId: "run-1", attempt: 1 },
      owner: { name: "runner-a", instance: "inst-1", command: "serve" },
      config,
      runFolder: "/r/run-1-1",
      workspace: "/ws",
      serverPassword: "a-password-of-24-chars!!",
      user: { uid: 1000, gid: 1001 },
      repositories: ["web", "api"],
    });
  };

  test("adds one writable mount per working tree and the read-only repositories file, after the artifact mounts", () => {
    expect(code().mounts.slice(build().mounts.length)).toEqual([
      {
        source: "/r/run-1-1/input/repositories.json",
        target: "/run/input/repositories.json",
        readOnly: true,
      },
      {
        source: "/r/run-1-1/repos/web",
        target: "/run/repos/web",
        readOnly: false,
      },
      {
        source: "/r/run-1-1/repos/api",
        target: "/run/repos/api",
        readOnly: false,
      },
    ]);
    expect(code().mounts.slice(0, build().mounts.length)).toEqual(
      build().mounts.map((m) => m),
    );
  });

  test("never mounts the Git data, the repos folder whole, or anything outside the run folder's own (CI-003)", () => {
    for (const mount of code().mounts) {
      expect(mount.source).not.toContain("/git");
      expect(mount.source).not.toMatch(/\/repos$/);
    }
    expect(code().env).not.toHaveProperty("GIT_CONFIG_VALUE_0");
  });
});
