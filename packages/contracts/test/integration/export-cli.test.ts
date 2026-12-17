import { afterEach, expect, test } from "bun:test";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const main = join(import.meta.dir, "../../src/main.ts");
const directories: string[] = [];

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "quatilo-contracts-cli-"));
  directories.push(dir);
  return dir;
}

function run(...args: string[]): { exitCode: number; output: string } {
  const result = Bun.spawnSync([process.execPath, main, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exitCode: result.exitCode,
    output: `${result.stdout.toString()}${result.stderr.toString()}`,
  };
}

function readAll(dir: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(dir)
      .toSorted()
      .map((name) => [name, readFileSync(join(dir, name), "utf8")]),
  );
}

test("the CLI exports byte-identical files twice and the check passes", () => {
  const dir = tempDir();
  expect(run("--dir", dir).exitCode).toBe(0);
  const first = readAll(dir);
  expect(Object.keys(first)).toContain("version.approved.v1.json");
  expect(Object.keys(first)).toContain("session.run.v1.json");
  expect(Object.keys(first)).toContain("run.attempt-ended.v1.json");
  expect(Object.keys(first)).toContain("artifact.title-changed.v1.json");
  expect(Object.keys(first)).toContain("artifact-file.added.v1.json");
  expect(Object.keys(first)).toContain(
    "execution-rollout.wait-changed.v1.json",
  );
  expect(Object.keys(first)).toContain("launch.admission-requested.v1.json");
  expect(Object.keys(first)).toContain("launch.comparison-recorded.v1.json");
  expect(Object.keys(first)).toContain("artifact.tags-changed.v1.json");
  expect(Object.keys(first)).toContain("pull-request.closed-outside.v1.json");
  expect(Object.keys(first)).toHaveLength(67);
  expect(run("--dir", dir).exitCode).toBe(0);
  expect(readAll(dir)).toEqual(first);
  expect(run("--check", "--dir", dir)).toMatchObject({ exitCode: 0 });
});

test("the CLI check fails with exit code 1 and names a changed file", () => {
  const dir = tempDir();
  run("--dir", dir);
  writeFileSync(join(dir, "session.run.v1.json"), "{}\n");
  const result = run("--check", "--dir", dir);
  expect(result.exitCode).toBe(1);
  expect(result.output).toContain("changed: session.run.v1.json");
  expect(result.output).toContain("bun run contracts:export");
});
