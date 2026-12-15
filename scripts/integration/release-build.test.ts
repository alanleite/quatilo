import { expect, test } from "bun:test";
import {
  appendFile,
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createCandidateValidator } from "../../apps/cli/src/adapters/candidate-validation";
import { pinnedImage } from "../../apps/runner/test/fixtures/requests";
import { prepareExampleLaunch } from "../prepare-example-launch.ts";
import { legacyLaunchers } from "../release-build.ts";
import {
  bunRevision,
  bunRuntimeDigests,
  releaseNoticesProblems,
} from "../release-notices.ts";
import { schemaFiles } from "../schema-files";

test("compiled candidate validators run without a source checkout or PostgreSQL", async () => {
  const target =
    process.platform === "darwin" && process.arch === "arm64"
      ? "darwin-arm64"
      : process.platform === "linux" && process.arch === "x64"
        ? "linux-x64"
        : null;
  if (target === null) throw new Error("unsupported test platform");
  const root = await mkdtemp(join(tmpdir(), "quatilo-release-validate-"));
  try {
    const bundle = join(root, "bundle");
    const build = Bun.spawn(
      [
        "bun",
        "--no-env-file",
        resolve(import.meta.dir, "../release-build.ts"),
        target,
        bundle,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    const [buildOutput, buildError] = await Promise.all([
      new Response(build.stdout).text(),
      new Response(build.stderr).text(),
    ]);
    if ((await build.exited) !== 0)
      throw new Error(`${buildOutput}\n${buildError}`);
    const binary = join(bundle, "quatilo");
    for (const [name, script] of legacyLaunchers()) {
      const path = join(bundle, name);
      expect((await stat(path)).mode & 0o100).toBe(0o100);
      expect(await Bun.file(path).text()).toBe(script);
    }
    for (const args of [["serve"], ["serve", "bad"], ["db", "bad"]]) {
      const bad = Bun.spawnSync([binary, ...args], {
        cwd: root,
        env: {},
      });
      expect(bad.exitCode).toBe(2);
    }
    expect(await Bun.file(join(bundle, "LICENSE")).text()).toContain(
      "Apache License",
    );
    const notices = await Bun.file(join(bundle, "THIRD_PARTY_NOTICES")).text();
    for (const content of [
      "Bun 1.4.5",
      `Runtime input executable: ${bunRuntimeDigests[target]}`,
      "Bun-FormatStackTraceForJS.txt",
      "Copyright (C) 2024 Jarred Sumner.",
      "MIT.txt\nMIT License",
      "WebKit-LICENSE-LGPL-2.1",
      "Copyright (c) 2001-2004 Fabrice Bellard",
      "05f0fafaa3be31e31d7b4b5c17dc60f62c991171",
      "d6375c72affe0f70222cdcb45012b10f0bf3a9d5",
      "Geist (vendored Studio web font",
      "@fontsource-variable/jetbrains-mono@",
      "The JetBrains Mono Project Authors",
      "@fontsource-variable/geist@",
      "The Geist Project Authors",
      "react@",
      "react-dom@",
      "scheduler@",
      "js-yaml@",
      "zod@",
      "parse5@",
      "entities@",
      "postgres@",
      "SIL OPEN FONT LICENSE",
      "Permission is hereby granted, free of charge",
    ])
      expect(notices).toContain(content);
    expect(notices).not.toContain("vitepress@");
    expect(releaseNoticesProblems(notices, target)).toEqual([]);
    for (const file of [
      "apps/studio/sql/migrations/001-artifact-archive.sql",
      "apps/orchestrator/migrations/003-launch-facts.sql",
    ])
      expect(await Bun.file(join(bundle, file)).exists()).toBe(true);
    const prepare = Bun.spawn([binary, "db", "prepare", "--coordinated"], {
      cwd: root,
      env: { PATH: process.env.PATH, DATABASE_URL: "" },
      stdout: "pipe",
      stderr: "pipe",
    });
    const prepareError = await new Response(prepare.stderr).text();
    expect(await prepare.exited).toBe(1);
    expect(prepareError).toContain("DATABASE_URL");
    const portProbe = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () => new Response(),
    });
    const port = portProbe.port;
    portProbe.stop(true);
    const dashboard = Bun.spawn(
      [binary, "serve", "dashboard", "--port", String(port)],
      {
        cwd: root,
        env: {
          DATABASE_URL: "postgres://synthetic:synthetic@127.0.0.1:1/quatilo",
          DASHBOARD_HOST: "0.0.0.0",
        },
        stdout: "pipe",
        stderr: "inherit",
        signal: AbortSignal.timeout(10_000),
      },
    );
    try {
      const line = await dashboard.stdout.getReader().read();
      expect(new TextDecoder().decode(line.value)).toContain(
        `http://127.0.0.1:${port}`,
      );
      const response = await fetch(`http://127.0.0.1:${port}/`);
      expect(response.ok).toBe(true);
      expect(await response.text()).toContain("<title>Quatilo · ");
      const misdirected = await fetch(`http://127.0.0.1:${port}/`, {
        headers: { host: `dashboard.example:${port}` },
      });
      expect(misdirected.status).toBe(421);
      await misdirected.body?.cancel();
    } finally {
      dashboard.kill();
      await dashboard.exited;
    }
    for (const file of schemaFiles)
      expect(await Bun.file(join(bundle, file)).exists()).toBe(true);
    expect(
      await Bun.file(join(bundle, "quatilo-studio-web-bundle.json")).exists(),
    ).toBe(false);
    const workspace = join(root, "workspace");
    await cp(resolve(import.meta.dir, "../../examples/workspace"), workspace, {
      recursive: true,
      filter: (path) => !/(?:^|\/)(?:\.env(?:\.|$)|node_modules$)/i.test(path),
    });
    await prepareExampleLaunch(workspace, join(root, "launch-state"));
    const runnerWorkspace = join(root, "runner-workspace");
    await mkdir(join(runnerWorkspace, ".opencode"), { recursive: true });
    await writeFile(join(runnerWorkspace, ".opencode", ".gitignore"), "*\n");
    const config = join(root, "runner.json");
    await writeFile(
      config,
      JSON.stringify({
        image: pinnedImage,
        runsFolder: root,
        credentialsFolder: root,
        memoryMiB: 1024,
        cpus: 1,
        processLimit: 256,
        unreachableGraceSeconds: 60,
      }),
    );
    for (const [app, ...args] of [
      ["studio", "--workspace", workspace],
      ["orchestrator", "--workspace", workspace],
      ["runner", "--workspace", runnerWorkspace, "--config", config],
      [
        "studio-web",
        "--workspace",
        workspace,
        "--studio",
        "http://127.0.0.1:1",
      ],
    ]) {
      const child = Bun.spawn([join(bundle, app), "validate", ...args], {
        cwd: root,
        env: { PATH: process.env.PATH },
        stdout: "pipe",
        stderr: "pipe",
      });
      const error = await new Response(child.stderr).text();
      expect({ app, exit: await child.exited, error }).toEqual({
        app,
        exit: 0,
        error: "",
      });
    }
    // `quatilo init` from the bundle alone: no repository, Bun or network.
    const start = join(root, "start");
    const initChild = Bun.spawn([join(bundle, "quatilo"), "init", start], {
      cwd: root,
      env: { PATH: "/usr/bin:/bin" },
      stdout: "pipe",
      stderr: "pipe",
    });
    const initError = await new Response(initChild.stderr).text();
    expect({ exit: await initChild.exited, initError }).toMatchObject({
      exit: 0,
    });
    const started = join(start, "workspace");
    expect(await Bun.file(join(started, "plugins/plugins.yaml")).exists()).toBe(
      false,
    );
    expect(
      await Bun.file(join(started, "studio-navigation.json")).exists(),
    ).toBe(true);
    expect((await stat(join(start, "credentials"))).mode & 0o777).toBe(0o700);
    expect(await Bun.file(join(started, "teams/team.yaml")).text()).toContain(
      "roles: [engineering, product]",
    );
    expect(
      await Bun.file(join(start, "credentials/README.md")).text(),
    ).toContain("- `openrouter`\n- `opencode-go`");
    const repeated = Bun.spawn([join(bundle, "quatilo"), "init", start], {
      cwd: root,
      env: { PATH: "/usr/bin:/bin" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(await repeated.exited).toBe(2);
    for (const [app, ...args] of [
      ["studio", "--workspace", started],
      ["orchestrator", "--workspace", started],
      ["studio-web", "--workspace", started, "--studio", "http://127.0.0.1:1"],
    ]) {
      const child = Bun.spawn([join(bundle, app), "validate", ...args], {
        cwd: root,
        env: { PATH: "/usr/bin:/bin" },
        stdout: "pipe",
        stderr: "pipe",
      });
      const error = await new Response(child.stderr).text();
      expect({ app, exit: await child.exited, error }).toEqual({
        app,
        exit: 0,
        error: "",
      });
    }
    const validate = createCandidateValidator({
      workspace,
      services: ["studio", "orchestrator", "runner", "studio-web"],
      runnerConfig: config,
      studioUrl: "http://127.0.0.1:1",
    });
    expect(await validate(bundle)).toEqual([]);
    const plugin = join(root, "fixture.mjs");
    await writeFile(
      plugin,
      "export default (request) => { setInterval(() => {}, 10000); return { ...request, compiled: true }; };\n",
    );
    const worker = Bun.spawn([binary, "plugin-worker", plugin], {
      cwd: root,
      env: {},
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
      signal: AbortSignal.timeout(10_000),
    });
    worker.stdin.write('{"operation":"manifest"}');
    await worker.stdin.end();
    const workerOutput = await new Response(worker.stdout).text();
    const workerError = await new Response(worker.stderr).text();
    expect({ exit: await worker.exited, workerError }).toEqual({
      exit: 0,
      workerError: "",
    });
    expect(JSON.parse(workerOutput)).toEqual({
      operation: "manifest",
      compiled: true,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60_000);

test("embeds a supplied Bun runtime in every release executable", async () => {
  const target = process.platform === "darwin" ? "darwin-arm64" : "linux-x64";
  const root = await mkdtemp(join(tmpdir(), "quatilo-replacement-runtime-"));
  const build = resolve(import.meta.dir, "../release-build.ts");
  const runtime = join(root, "replacement bun");
  const bundle = join(root, "bundle");
  const command = [
    process.execPath,
    build,
    target,
    bundle,
    "--runtime",
    runtime,
  ];
  try {
    const missing = Bun.spawnSync(command);
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr.toString()).toContain("ENOENT");

    await writeFile(runtime, "not a Bun runtime");
    const invalid = Bun.spawnSync(command);
    expect(invalid.exitCode).toBe(1);
    expect(invalid.stderr.toString()).toContain(`does not match ${target}`);

    await copyFile(process.execPath, runtime);
    await appendFile(runtime, "stock-runtime-digest-test");
    const unpinned = Bun.spawnSync([runtime, build, target, bundle]);
    expect(unpinned.exitCode).toBe(1);
    expect(unpinned.stderr.toString()).toContain(
      `Bun runtime digest differs from the audited ${target} release`,
    );
    expect(await Bun.file(join(bundle, "LICENSE")).exists()).toBe(false);

    const marker = "quatilo-replacement-bun-runtime".padEnd(
      bunRevision.length,
      "!",
    );
    const runtimeBytes = Buffer.from(
      await Bun.file(process.execPath).arrayBuffer(),
    );
    const revisionOffset = runtimeBytes.indexOf(bunRevision);
    expect(revisionOffset).toBeGreaterThanOrEqual(0);
    runtimeBytes.write(marker, revisionOffset, bunRevision.length, "ascii");
    await writeFile(runtime, runtimeBytes);
    const child = Bun.spawn(command, { stdout: "ignore", stderr: "pipe" });
    const error = await new Response(child.stderr).text();
    expect({ exit: await child.exited, error }).toEqual({ exit: 0, error: "" });
    const executable = await Bun.file(join(bundle, "quatilo")).arrayBuffer();
    expect(Buffer.from(executable).includes(marker)).toBe(true);
    expect(
      await Bun.file(join(bundle, "THIRD_PARTY_NOTICES")).text(),
    ).toContain("Local replacement runtime:");
    expect(
      releaseNoticesProblems(
        await Bun.file(join(bundle, "THIRD_PARTY_NOTICES")).text(),
        target,
      ),
    ).toEqual([`runtime is not the audited ${target} Bun runtime`]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60_000);
