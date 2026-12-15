import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupStudio, pilotWorker } from "../pilot-proof-cleanup.ts";

test("does not signal a reused PID or an unrelated test process", () => {
  expect(
    pilotWorker(
      "bun test --test-worker /pilot/register.ts",
      "/pilot/register.ts",
    ),
  ).toBe(true);
  expect(
    pilotWorker(
      "bun test --test-worker /other/register.ts",
      "/pilot/register.ts",
    ),
  ).toBe(false);
  expect(pilotWorker("bun /pilot/register.ts", "/pilot/register.ts")).toBe(
    false,
  );
});

test("cleans only registered Studio resources and retains invalid or failed ones", async () => {
  const root = mkdtempSync(join(tmpdir(), "pilot-cleanup-"));
  const parent = join(root, ".studio-test");
  const make = (pid: number, id: string, workspacePid = pid) => {
    const data = join(parent, `e2e-${pid}`);
    const workspace = join(parent, `workspace-${pid}`);
    mkdirSync(data, { recursive: true });
    mkdirSync(workspace);
    writeFileSync(
      join(data, "state.json"),
      JSON.stringify({
        id,
        workspace: join(parent, `workspace-${workspacePid}`),
      }),
    );
    return { data, workspace };
  };
  try {
    const owned = make(10001, "abcdef123456");
    const other = make(10002, "abcdef123457");
    const invalid = make(10003, "abcdef123458", 10002);
    const failed = make(10004, "abcdef123459");
    const calls: string[][] = [];
    const clean = await cleanupStudio(
      root,
      ["10001", "10003", "10004", "../10002"],
      99999999,
      (args) => {
        calls.push(args);
        return !args.includes("quatilo-up-abcdef123459");
      },
    );
    expect(clean).toBe(false);
    expect(calls).toEqual([
      ["rm", "--force", "quatilo-up-abcdef123456"],
      ["volume", "rm", "--force", "quatilo-up-abcdef123456"],
      ["rm", "--force", "quatilo-up-abcdef123459"],
    ]);
    for (const path of Object.values(owned))
      expect(existsSync(path)).toBe(false);
    for (const path of [
      ...Object.values(other),
      ...Object.values(invalid),
      ...Object.values(failed),
    ])
      expect(existsSync(path)).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
