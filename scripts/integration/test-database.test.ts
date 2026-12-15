// The test database on real Docker: the command sees a database of its own,
// and the container is gone after success, failure and a stop request; a
// container left by a run that no longer runs is removed by the next run.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { hostname } from "node:os";
import { join } from "node:path";
import { ownerLabel, ownerOf, postgresImage } from "../test-database.ts";

const script = join(import.meta.dir, "../test-database.ts");

const containersOf = (pid: number): string[] =>
  String(
    spawnSync("docker", [
      "ps",
      "--all",
      "--filter",
      `label=${ownerLabel}=${ownerOf(hostname(), pid)}`,
      "--format",
      "{{.Names}}",
    ]).stdout,
  )
    .split("\n")
    .filter((line) => line !== "");

const wrapped = (
  code: string,
  env: Record<string, string> = {},
  stdin = false,
) =>
  Bun.spawn(["bun", script, "bun", "-e", code], {
    stdin: stdin ? "pipe" : "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, TEST_DATABASE_URL: "", ...env },
  });

const query = `import postgres from "postgres";
const sql = postgres(process.env.DATABASE_URL, { max: 1 });
const [row] = await sql\`select current_user as who\`;
console.log(row.who, new URL(process.env.DATABASE_URL).port);
await sql.end();`;

test("the command reaches its own database, and the container goes when it ends", async () => {
  const child = wrapped(query);
  const [code, out] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
  ]);
  expect(code).toBe(0);
  expect(out.trim()).toMatch(/^quatilo \d+$/);
  expect(containersOf(child.pid)).toEqual([]);
}, 90_000);

/** The first line a run prints, read while it keeps running. */
async function firstLine(child: ReturnType<typeof wrapped>): Promise<string> {
  const reader = (child.stdout as ReadableStream<Uint8Array>).getReader();
  let text = "";
  while (!text.includes("\n")) {
    const { value, done } = await reader.read();
    if (done) break;
    text += new TextDecoder().decode(value);
  }
  reader.releaseLock();
  return text.trim();
}

test("two runs alive at once each have their own database", async () => {
  // Each keeps its database until its standard input closes.
  const holding = `${query}\nawait Bun.stdin.text();`;
  const runs = [wrapped(holding, {}, true), wrapped(holding, {}, true)];
  const lines = await Promise.all(runs.map(firstLine));
  expect(runs.map((r) => containersOf(r.pid))).toEqual([
    [expect.any(String)],
    [expect.any(String)],
  ]);
  const ports = lines.map((l) => l.split(" ")[1]);
  expect(ports[0]).toMatch(/^\d+$/);
  expect(ports[0]).not.toBe(ports[1]);
  for (const r of runs) (r.stdin as { end: () => void }).end();
  expect(await Promise.all(runs.map((r) => r.exited))).toEqual([0, 0]);
  expect(runs.flatMap((r) => containersOf(r.pid))).toEqual([]);
}, 90_000);

test("a failing command's exit code passes through and the container goes", async () => {
  const child = wrapped("process.exit(7)");
  expect(await child.exited).toBe(7);
  expect(containersOf(child.pid)).toEqual([]);
}, 90_000);

test("a stop request ends the command and removes the container", async () => {
  const child = wrapped("await Bun.sleep(120_000)");
  const deadline = Date.now() + 60_000;
  while (containersOf(child.pid).length === 0 && Date.now() < deadline)
    await Bun.sleep(100);
  expect(containersOf(child.pid)).toHaveLength(1);
  await Bun.sleep(2000);
  child.kill("SIGINT");
  expect(await child.exited).toBe(130);
  expect(containersOf(child.pid)).toEqual([]);
}, 90_000);

test("a container whose run no longer runs is removed by the next run", async () => {
  const gone = Bun.spawn(["true"]);
  await gone.exited;
  const name = `quatilo-test-db-stale-${process.pid}`;
  const created = spawnSync("docker", [
    "create",
    "--name",
    name,
    "--label",
    `${ownerLabel}=${ownerOf(hostname(), gone.pid)}`,
    postgresImage(),
  ]);
  expect(created.status).toBe(0);
  const child = wrapped("");
  // Another check's run may sweep it first; either way it is gone.
  expect(await child.exited).toBe(0);
  expect(containersOf(gone.pid)).toEqual([]);
}, 90_000);

test("a supplied TEST_DATABASE_URL is ignored", async () => {
  const given = "postgresql://someone:secret@127.0.0.1:1/elsewhere";
  const child = wrapped("console.log(process.env.DATABASE_URL)", {
    TEST_DATABASE_URL: given,
  });
  const [code, out] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
  ]);
  expect(code).toBe(0);
  expect(out.trim()).not.toBe(given);
  expect(containersOf(child.pid)).toEqual([]);
}, 30_000);
