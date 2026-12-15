import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import { enterIntegrationQueue } from "../integration-queue.ts";
import { classify, isTest, readFiles, selection } from "../test-suites.ts";
import { buildImage } from "./image.ts";
import { syntheticExit } from "./outcome.ts";
import { integrationWorkers } from "./workers.ts";

export async function runSyntheticSession(
  args: string[],
  options: { queue: boolean },
) {
  const realDocker = process.env.QUATILO_REAL_DOCKER ?? Bun.which("docker");
  const bun = Bun.which("bun");
  if (!realDocker || !bun) throw new Error("Docker and Bun are required");
  using _queue = options.queue ? await enterIntegrationQueue() : undefined;
  const root = resolve(import.meta.dir, "../..");
  const started = performance.now();
  const files = Object.keys(readFiles(root)).filter(isTest);
  const integration = classify(files).integration.map((file) => `./${file}`);
  if (integration.length === 0)
    throw new Error("No integration test files found");
  const selected = selection(args, integration);
  const image = buildImage();
  const scope = randomBytes(12).toString("hex");
  const network = `quatilo-synthetic-${scope}`;
  const testRoot = join(root, ".runner-test");
  mkdirSync(testRoot, { recursive: true });
  const folder = mkdtempSync(join(testRoot, "synthetic-run-"));
  const bin = join(folder, "bin");
  const credentials = join(folder, "credentials");
  const log = join(folder, "unexpected.log");
  mkdirSync(bin);
  mkdirSync(credentials);
  writeFileSync(log, "");
  for (const provider of ["opencode-go", "openrouter"])
    writeFileSync(join(credentials, provider), "synthetic-not-a-key\n");
  const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
  const wrapper = join(bin, "docker");
  writeFileSync(
    wrapper,
    `#!/bin/sh\nexec ${quote(bun)} ${quote(join(import.meta.dir, "docker.ts"))} "$@"\n`,
  );
  chmodSync(wrapper, 0o755);
  const docker = (args: string[]) =>
    spawnSync(realDocker, args, { encoding: "utf8" });
  let created = false;
  let child: ReturnType<typeof Bun.spawn> | null = null;
  let stopped = false;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.on(signal, () => {
      stopped = true;
      child?.kill(signal);
    });

  try {
    const createdNetwork = docker([
      "network",
      "create",
      "--internal",
      "--label",
      `quatilo.synthetic.scope=${scope}`,
      network,
    ]);
    if (createdNetwork.status !== 0)
      throw new Error(
        `cannot create isolated test network: ${createdNetwork.stderr}`,
      );
    created = true;
    const env = { ...process.env };
    for (const key of [
      "OPENROUTER_API_KEY",
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "OPENCODE_API_KEY",
    ])
      delete env[key];
    Object.assign(env, {
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      QUATILO_REAL_DOCKER: realDocker,
      QUATILO_SYNTHETIC_NETWORK: network,
      QUATILO_SYNTHETIC_IMAGE: image,
      QUATILO_SYNTHETIC_LOG: log,
      QUATILO_SYNTHETIC_SCOPE: scope,
      QUATILO_SYNTHETIC_CREDENTIALS: credentials,
    });
    if (stopped) process.exitCode = 130;
    else {
      child = Bun.spawn(
        [
          bun,
          join(root, "scripts/test-database.ts"),
          "--databases",
          String(integrationWorkers(availableParallelism())),
          bun,
          "test",
          ...selected,
          ...args,
        ],
        { cwd: root, env, stdio: ["inherit", "inherit", "inherit"] },
      );
      const status = await child.exited;
      const unexpected = readFileSync(log, "utf8");
      if (unexpected !== "") {
        console.error(`Unexpected scripted provider requests:\n${unexpected}`);
      }
      process.exitCode = syntheticExit(stopped ? 130 : status, unexpected);
      const seconds = (performance.now() - started) / 1000;
      console.log(
        `Integration: ${selected.length || "selected"} files, ${seconds.toFixed(1)} s of a 480 s budget`,
      );
      if (seconds > 480) process.exitCode = 1;
    }
  } finally {
    if (created) {
      const relays = docker([
        "ps",
        "--all",
        "--quiet",
        "--filter",
        `label=quatilo.synthetic.scope=${scope}`,
      ]);
      const ids = relays.stdout.trim().split("\n").filter(Boolean);
      if (ids.length > 0) {
        console.error(`Synthetic session leaked ${ids.length} container(s)`);
        docker(["rm", "--force", ...ids]);
        process.exitCode = 1;
      }
      const removed = docker(["network", "rm", network]);
      if (removed.status !== 0) {
        console.error(
          `Cannot remove test network ${network}: ${removed.stderr}`,
        );
        process.exitCode = 1;
      }
    }
    rmSync(folder, { recursive: true, force: true });
  }
}

if (import.meta.main)
  await runSyntheticSession(process.argv.slice(2), { queue: true });
