import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { enterIntegrationQueue } from "./integration-queue.ts";
import { cleanupStudio, pilotWorker } from "./pilot-proof-cleanup.ts";

const root = resolve(import.meta.dir, "..");
const tests = [
  "apps/studio/test/integration/studio.e2e.test.ts",
  "apps/orchestrator/test/integration/orchestrator.e2e.test.ts",
  "apps/runner/test/integration/run-folders.contract.test.ts",
  "apps/runner/test/integration/run-step.e2e.test.ts",
  "apps/runner/test/integration/clean-up.test.ts",
  "scripts/integration/pilot-proof-cleanup.test.ts",
];

using _queue = await enterIntegrationQueue();
console.log("Pilot proof: disposable databases and scripted provider");
const registry = mkdtempSync(join(tmpdir(), "quatilo-pilot-proof-"));
const child = Bun.spawn(
  [
    "bun",
    "-e",
    'import { runSyntheticSession } from "./scripts/synthetic-session/run.ts"; await runSyntheticSession(process.argv.slice(1), { queue: false });',
    "--",
    ...tests,
    "--preload",
    join(import.meta.dir, "pilot-proof-register.ts"),
  ],
  {
    cwd: root,
    detached: true,
    env: { ...process.env, QUATILO_PILOT_REGISTRY: registry },
    stdio: ["inherit", "inherit", "inherit"],
  },
);
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    child.kill(signal);
  });
const status = await child.exited;
const registrations = readdirSync(registry);
// Bun's parallel workers have their own process groups.
for (const pid of registrations) {
  if (!/^[1-9]\d*$/.test(pid)) continue;
  const worker = spawnSync("ps", ["-o", "args=", "-p", pid], {
    encoding: "utf8",
  });
  if (
    worker.status !== 0 ||
    !pilotWorker(
      worker.stdout,
      join(import.meta.dir, "pilot-proof-register.ts"),
    )
  )
    continue;
  try {
    process.kill(-Number(pid), "SIGTERM");
  } catch (error) {
    if ((error as { code?: string }).code !== "ESRCH") throw error;
  }
}
try {
  process.kill(-child.pid, "SIGTERM");
} catch (error) {
  if ((error as { code?: string }).code !== "ESRCH") throw error;
}
const clean = await cleanupStudio(root, registrations, child.pid, (args) => {
  const result = spawnSync("docker", args, { encoding: "utf8" });
  if (result.status === 0 || result.stderr?.includes("No such")) return true;
  console.error(`Pilot proof: Docker cleanup failed: ${result.stderr}`);
  return false;
});
if (clean) rmSync(registry, { recursive: true, force: true });
else console.error(`Pilot proof: cleanup registry retained at ${registry}`);
process.exitCode = clean ? status : status || 1;
