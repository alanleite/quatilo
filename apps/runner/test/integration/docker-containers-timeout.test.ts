// A `docker` command that never exits, as with a stalled Docker daemon or
// virtual machine: the adapter kills its process group after a time limit and
// answers with the values it gives when Docker fails, so the timeout, a
// cancel and the cleanup can go on. No Docker is needed: the adapter runs a
// shell that starts a `sleep` that never ends, in place of `docker`.
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createDockerContainers } from "../../src/adapters/docker-containers.ts";
import { testConfig, testSpec, uniqueRunId } from "../fixtures/requests.ts";
import { testFolder } from "./setup.ts";

const folders: string[] = [];

/** The pids of the sleeps the hanging commands started. */
const sleeps = (folder: string): number[] => {
  const file = join(folder, "pids");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map(Number);
};

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

afterEach(() => {
  for (const folder of folders.splice(0)) {
    for (const pid of sleeps(folder))
      if (alive(pid)) process.kill(pid, "SIGKILL");
    rmSync(folder, { recursive: true, force: true });
  }
});

describe("docker containers: a docker command that never exits", () => {
  test("every call ends within its time limit with the failure value, and the command's processes are killed", async () => {
    const folder = testFolder("docker-hang");
    folders.push(folder);
    // `sh -c script pids args...`: the script records the sleep's pid in
    // `pids` ($0) and waits for it; Docker's arguments land in $1... unused.
    const containers = createDockerContainers({
      command: [
        "sh",
        "-c",
        'sleep 3600 & echo $! >> "$0"; wait',
        join(folder, "pids"),
      ],
      timeoutMs: 300,
      runTimeoutMs: 300,
    });
    const runId = uniqueRunId("hang");
    const spec = testSpec({
      runId,
      runFolder: join(folder, runId),
      workspace: folder,
      config: testConfig({ credentialsFolder: folder }),
    });
    const began = Date.now();
    const answers = await Promise.all([
      containers.imageExists("quatilo-runner-session:hang"),
      containers.start(spec),
      containers.state(spec.name),
      containers.options(spec.name),
      containers.remove(spec.name),
      containers.list(spec.name),
    ]);
    expect(Date.now() - began).toBeLessThan(3000);
    expect(answers).toEqual([
      "unknown",
      { kind: "start-failed", reason: expect.any(String) },
      { kind: "unknown" },
      "unknown",
      "failed",
      "failed",
    ]);
    // The whole process group is gone, the sleep the shell started included.
    const pids = sleeps(folder);
    expect(pids).toHaveLength(6);
    const deadline = Date.now() + 2000;
    while (pids.some(alive) && Date.now() < deadline) await Bun.sleep(50);
    expect(pids.filter(alive)).toEqual([]);
  }, 5000);
});
