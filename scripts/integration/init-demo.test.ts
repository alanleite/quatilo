import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseEnv } from "../../apps/orchestrator/src/domain/workspace.ts";
import {
  recreate,
  urlAs,
} from "../../apps/orchestrator/test/integration/setup.ts";

test("the release creates a demo that the compiled Orchestrator starts with", async () => {
  const target =
    process.platform === "darwin" && process.arch === "arm64"
      ? "darwin-arm64"
      : process.platform === "linux" && process.arch === "x64"
        ? "linux-x64"
        : null;
  if (!target) throw new Error("unsupported test platform");

  const root = await mkdtemp(join(tmpdir(), "quatilo-init-demo-"));
  const bundle = join(root, "bundle");
  const output = join(root, "my demo");
  const workspace = join(output, "workspace");
  const env = { PATH: "/usr/bin:/bin", USER: "demo" };
  const run = (program: string, ...args: string[]) =>
    Bun.spawnSync([join(bundle, program), ...args], {
      cwd: root,
      env,
      timeout: 10_000,
    });

  try {
    await recreate();
    const build = Bun.spawnSync(
      [
        process.execPath,
        "--no-env-file",
        resolve(import.meta.dir, "../release-build.ts"),
        target,
        bundle,
      ],
      { timeout: 30_000 },
    );
    expect({ exit: build.exitCode, error: build.stderr.toString() }).toEqual({
      exit: 0,
      error: "",
    });

    const linked = join(root, "linked");
    const outside = join(root, "outside");
    await mkdir(linked);
    await mkdir(outside);
    await symlink(outside, join(linked, "demo-state"));
    expect(run("quatilo", "init", linked, "--demo").exitCode).toBe(2);
    expect(await readdir(linked)).toEqual(["demo-state"]);
    expect(await readdir(outside)).toEqual([]);

    const init = run("quatilo", "init", output, "--demo");
    expect(init.exitCode).toBe(0);
    expect(init.stderr.toString()).toContain("nothing real is deployed");
    const envPath = join(workspace, ".env");
    expect((await stat(envPath)).mode & 0o777).toBe(0o600);
    const settings = parseEnv(await Bun.file(envPath).text());
    expect(settings.METRICS_SCENARIO_FILE).toBe(
      join(output, "demo-state", "metrics.json"),
    );
    for (const [app, ...args] of [
      ["studio"],
      ["orchestrator"],
      ["studio-web", "--studio", "http://127.0.0.1:1"],
    ]) {
      const checked = run(app, "validate", "--workspace", workspace, ...args);
      expect({
        app,
        exit: checked.exitCode,
        error: checked.stderr.toString(),
      }).toEqual({
        app,
        exit: 0,
        error: "",
      });
    }
    const navigation = await Bun.file(
      join(workspace, "studio-navigation.json"),
    ).json();
    expect(navigation.stages).toContainEqual(
      expect.objectContaining({
        id: "learning",
        start: [{ label: "New feedback", flow: "feedback" }],
      }),
    );

    const orchestrator = Bun.spawn(
      [join(bundle, "orchestrator"), "serve", "--workspace", workspace],
      {
        cwd: root,
        env: { ...env, DATABASE_URL: urlAs("components") },
        stdout: "ignore",
        stderr: "pipe",
        signal: AbortSignal.timeout(10_000),
      },
    );
    const decoder = new TextDecoder();
    let log = "";
    try {
      for await (const chunk of orchestrator.stderr) {
        log += decoder.decode(chunk, { stream: true });
        if (log.includes("the Orchestrator reads facts after")) break;
      }
      expect(log).toContain("the Orchestrator reads facts after");
    } finally {
      orchestrator.kill();
      await orchestrator.exited;
    }

    const inventory = {
      metric: "orders",
      service: "api",
      environment: "test",
    };
    const answer = Bun.spawnSync(
      [
        join(bundle, "orchestrator"),
        "plugin-worker",
        join(workspace, "node_modules/metrics-disk/index.js"),
      ],
      {
        cwd: root,
        env: { ...env, METRICS_SCENARIO_FILE: settings.METRICS_SCENARIO_FILE },
        stdin: new TextEncoder().encode(
          JSON.stringify({
            capability: "metrics",
            version: 1,
            operation: "exists",
            data: inventory,
          }),
        ),
        timeout: 10_000,
      },
    );
    expect({ exit: answer.exitCode, error: answer.stderr.toString() }).toEqual({
      exit: 0,
      error: "",
    });
    expect(JSON.parse(answer.stdout.toString()).data).toEqual({
      ...inventory,
      existence: "present",
      observedAt: settings.ALERTS_TIME,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60_000);
