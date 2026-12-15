import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const script = resolve(import.meta.dir, "feature-start.ts");

// Git exports variables such as GIT_DIR and GIT_INDEX_FILE to hooks; they must
// not leak into the temporary repositories when this suite runs in pre-commit.
const env: Record<string, string> = {
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};
for (const [key, value] of Object.entries(process.env))
  if (!key.startsWith("GIT_") && value !== undefined) env[key] = value;

function sh(command: string[], cwd: string) {
  const result = Bun.spawnSync(command, {
    cwd,
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    code: result.exitCode,
    out: result.stdout.toString().trim(),
    err: result.stderr.toString().trim(),
  };
}

function git(args: string[], cwd: string) {
  const result = sh(["git", ...args], cwd);
  if (result.code !== 0)
    throw new Error(`git ${args.join(" ")}: ${result.err}`);
  return result.out;
}

function commit(cwd: string, file: string) {
  writeFileSync(join(cwd, file), file);
  git(["add", "."], cwd);
  git(["commit", "-q", "-m", file], cwd);
  return git(["rev-parse", "HEAD"], cwd);
}

let root: string;
let seed: string;
let repo: string;
let worktrees: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "feature-start-"));
  const origin = join(root, "origin.git");
  seed = join(root, "seed");
  repo = join(root, "work", "project");
  worktrees = join(root, "work", ".worktrees", "project");
  git(["init", "-q", "--bare", "-b", "main", origin], root);
  git(["init", "-q", "-b", "main", seed], root);
  writeFileSync(
    join(seed, "package.json"),
    JSON.stringify({
      name: "fixture",
      private: true,
      scripts: { prepare: "bun -e \"await Bun.write('installed', 'yes')\"" },
    }),
  );
  writeFileSync(join(seed, ".gitignore"), "installed\nnode_modules\n");
  commit(seed, "first");
  git(["remote", "add", "origin", origin], seed);
  git(["push", "-q", "origin", "main"], seed);
  mkdirSync(join(root, "work"));
  git(["clone", "-q", origin, repo], root);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const start = (name: string[], cwd = repo) => sh(["bun", script, ...name], cwd);

describe("feature:start", () => {
  test("creates the worktree from the updated origin/main with no upstream and installs", () => {
    const latest = commit(seed, "second");
    git(["push", "-q", "origin", "main"], seed);

    const result = start(["001-thing"]);
    expect(result.code).toBe(0);

    const folder = join(worktrees, "001-thing");
    expect(git(["rev-parse", "--abbrev-ref", "HEAD"], folder)).toBe(
      "001-thing",
    );
    expect(git(["rev-parse", "HEAD"], folder)).toBe(latest);
    expect(
      sh(["git", "rev-parse", "--abbrev-ref", "001-thing@{upstream}"], folder)
        .code,
    ).not.toBe(0);
    expect(
      sh(["git", "config", "--get", "branch.001-thing.merge"], repo).code,
    ).not.toBe(0);
    expect(existsSync(join(folder, "installed"))).toBe(true);
    expect(git(["status", "--porcelain", "--untracked-files=all"], repo)).toBe(
      "",
    );
  }, 60_000);

  test("derives the folder from the main repository when run inside a worktree", () => {
    expect(start(["001-first"]).code).toBe(0);
    const result = start(["002-second"], join(worktrees, "001-first"));
    expect(result.code).toBe(0);
    expect(existsSync(join(worktrees, "002-second", "installed"))).toBe(true);
  }, 60_000);

  test("refuses when the branch already exists", () => {
    git(["branch", "003-taken"], repo);
    const result = start(["003-taken"]);
    expect(result.code).not.toBe(0);
    expect(result.err).toContain("already exists");
    expect(existsSync(join(worktrees, "003-taken"))).toBe(false);
  });

  test("refuses when the branch already exists on origin", () => {
    git(["push", "-q", "origin", "main:004-remote-only"], seed);
    const result = start(["004-remote-only"]);
    expect(result.code).not.toBe(0);
    expect(result.err).toContain("already exists on origin");
    expect(existsSync(join(worktrees, "004-remote-only"))).toBe(false);
  });

  test("refuses when a local branch already uses the same number", () => {
    git(["branch", "006-other"], repo);
    const result = start(["006-thing"]);
    expect(result.code).not.toBe(0);
    expect(result.err).toContain("006 is already used by 006-other");
    expect(existsSync(join(worktrees, "006-thing"))).toBe(false);
  });

  test("refuses when an origin branch already uses the same number", () => {
    git(["push", "-q", "origin", "main:007-other"], seed);
    const result = start(["007-thing"]);
    expect(result.code).not.toBe(0);
    expect(result.err).toContain("007 is already used by 007-other");
    expect(existsSync(join(worktrees, "007-thing"))).toBe(false);
  });

  test("refuses when the folder already exists", () => {
    mkdirSync(join(worktrees, "005-busy"), { recursive: true });
    const result = start(["005-busy"]);
    expect(result.code).not.toBe(0);
    expect(result.err).toContain("already exists");
    expect(
      sh(["git", "show-ref", "--verify", "refs/heads/005-busy"], repo).code,
    ).not.toBe(0);
  });

  test("refuses a missing or invalid name", () => {
    expect(start([]).code).not.toBe(0);
    expect(start(["001-bad..name"]).code).not.toBe(0);
    expect(existsSync(worktrees)).toBe(false);
  });

  test("refuses a name without a three-digit spec number", () => {
    for (const name of [
      "thing",
      "12-thing",
      "0012-thing",
      "001-",
      "001thing",
    ]) {
      const result = start([name]);
      expect(result.code).not.toBe(0);
      expect(result.err).toContain("three-digit spec number");
    }
    expect(existsSync(worktrees)).toBe(false);
  });
});
