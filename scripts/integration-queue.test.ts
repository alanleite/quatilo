import type { Subprocess } from "bun";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let folder: string;
let lock: string;
const workers: Subprocess<"pipe", "pipe", "pipe">[] = [];

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "quatilo-queue-test-"));
  lock = join(folder, "lock");
});

afterEach(async () => {
  for (const child of workers.splice(0)) {
    child.kill("SIGKILL");
    await child.exited;
  }
  rmSync(folder, { recursive: true, force: true });
});

function legacyWrapper(args: string[]) {
  return [
    "/bin/sh",
    "-c",
    `lock=${JSON.stringify(lock)}
while ! mkdir "$lock" 2>/dev/null; do sleep 1; done
trap 'rmdir "$lock"' EXIT
printf 'locked\\n'
"$@"`,
    "legacy-wrapper",
    ...args,
  ];
}

function worker(fail = false, ci = "false", skip = "0", legacy = false) {
  const args = [
    process.execPath,
    "-e",
    `
      import { enterIntegrationQueue } from "./integration-queue.ts";
      using queue = await enterIntegrationQueue(${JSON.stringify(lock)});
      console.log("entered");
      await Bun.stdin.text();
      if (${fail}) throw new Error("test command failed");
      `,
  ];
  const child = Bun.spawn(legacy ? legacyWrapper(args) : args, {
    cwd: import.meta.dir,
    env: { ...process.env, CI: ci, QUATILO_SKIP_INTEGRATION_LOCK: skip },
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  workers.push(child);
  return child;
}

async function firstOutput(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  try {
    const { value } = await reader.read();
    return new TextDecoder().decode(value);
  } finally {
    reader.releaseLock();
  }
}

test("two processes serialize, including when the owner fails", async () => {
  const first = worker(true);
  expect(await firstOutput(first.stdout)).toContain("entered");
  const second = worker(false, "false", "1");
  expect(await firstOutput(second.stderr)).toContain("Waiting");
  expect(readdirSync(lock)[0]).toStartWith(`${first.pid}-`);

  first.stdin.end();
  expect(await first.exited).toBe(1);
  expect(await firstOutput(second.stdout)).toContain("entered");
  expect(readdirSync(lock)[0]).toStartWith(`${second.pid}-`);
  second.stdin.end();
  expect(await second.exited).toBe(0);
  expect(existsSync(lock)).toBe(false);
});

test("competing processes recover a killed owner's lock without overlapping", async () => {
  const dead = worker();
  expect(await firstOutput(dead.stdout)).toContain("entered");
  dead.kill("SIGKILL");
  expect(await dead.exited).toBe(137);

  const contenders = [worker(), worker()] as const;
  const entered = contenders.map(async (child) => {
    const output = await firstOutput(child.stdout);
    if (!output) throw new Error(await new Response(child.stderr).text());
    expect(output).toContain("entered");
    return child;
  });
  const first = await Promise.race(entered);
  const second = first === contenders[0] ? contenders[1] : contenders[0];
  expect(readdirSync(lock)[0]).toStartWith(`${first.pid}-`);
  first.stdin.end();
  expect(await first.exited).toBe(0);
  await Promise.all(entered);
  expect(readdirSync(lock)[0]).toStartWith(`${second.pid}-`);
  second.stdin.end();
  expect(await second.exited).toBe(0);
  expect(existsSync(lock)).toBe(false);
});

test("an ownerless legacy directory is left for its holder to remove", async () => {
  mkdirSync(lock);
  const queued = worker();
  expect(await firstOutput(queued.stderr)).toContain("Waiting");
  expect(readdirSync(lock)).toEqual([]);
  rmdirSync(lock);
  expect(await firstOutput(queued.stdout)).toContain("entered");
  queued.stdin.end();
  expect(await queued.exited).toBe(0);
  expect(existsSync(lock)).toBe(false);
});

test("a legacy wrapper's descendant uses the lock the wrapper already holds", async () => {
  const nested = worker(false, "false", "0", true);
  const output = await firstOutput(nested.stdout);
  expect(output).toContain("locked");
  if (!output.includes("entered"))
    expect(await firstOutput(nested.stdout)).toContain("entered");
  expect(readdirSync(lock)).toEqual([]);
  const old = new Date(Date.now() - 31 * 60_000);
  utimesSync(lock, old, old);
  const unrelated = worker();
  expect(await firstOutput(unrelated.stderr)).toContain("Waiting");
  expect(readdirSync(lock)).toEqual([]);
  nested.stdin.end();
  expect(await nested.exited).toBe(0);
  expect(await firstOutput(unrelated.stdout)).toContain("entered");
  unrelated.stdin.end();
  expect(await unrelated.exited).toBe(0);
  expect(existsSync(lock)).toBe(false);
});

test("a live legacy wrapper holding an old lock can be sleeping", async () => {
  const holder = Bun.spawn(legacyWrapper(["sleep", "2"]), {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  workers.push(holder);
  expect(await firstOutput(holder.stdout)).toContain("locked");
  const old = new Date(Date.now() - 31 * 60_000);
  utimesSync(lock, old, old);
  const queued = worker();
  expect(await firstOutput(queued.stderr)).toContain("Waiting");
  expect(readdirSync(lock)).toEqual([]);
  expect(await holder.exited).toBe(0);
  expect(await firstOutput(queued.stdout)).toContain("entered");
  queued.stdin.end();
  expect(await queued.exited).toBe(0);
});

test("a late recovery marker cannot block release of a new lock", async () => {
  const owner = worker();
  expect(await firstOutput(owner.stdout)).toContain("entered");
  symlinkSync(`${process.pid}-${randomUUID()}`, join(lock, ".recovery"));
  owner.stdin.end();
  expect(await owner.exited).toBe(0);
  expect(readdirSync(folder)).toEqual([]);
});

test("an old ownerless legacy lock is recovered without overlapping contenders", async () => {
  mkdirSync(lock);
  const old = new Date(Date.now() - 31 * 60_000);
  utimesSync(lock, old, old);
  const contenders = [worker(), worker()] as const;
  const entered = contenders.map(async (child) => {
    expect(await firstOutput(child.stdout)).toContain("entered");
    return child;
  });
  const first = await Promise.race(entered);
  const second = first === contenders[0] ? contenders[1] : contenders[0];
  expect(readdirSync(lock)[0]).toStartWith(`${first.pid}-`);
  first.stdin.end();
  expect(await first.exited).toBe(0);
  await Promise.all(entered);
  expect(readdirSync(lock)[0]).toStartWith(`${second.pid}-`);
  second.stdin.end();
  expect(await second.exited).toBe(0);
  expect(readdirSync(folder)).toEqual([]);
});

test("an isolated CI job can opt out of the queue", async () => {
  const owner = worker();
  expect(await firstOutput(owner.stdout)).toContain("entered");
  const isolated = worker(false, "true", "1");
  expect(await firstOutput(isolated.stdout)).toContain("entered");
  expect(readdirSync(lock)[0]).toStartWith(`${owner.pid}-`);
  isolated.stdin.end();
  expect(await isolated.exited).toBe(0);
  owner.stdin.end();
  expect(await owner.exited).toBe(0);
  expect(existsSync(lock)).toBe(false);
});
