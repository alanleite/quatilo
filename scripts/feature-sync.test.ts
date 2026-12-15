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

const script = resolve(import.meta.dir, "feature-sync.ts");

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

function commit(cwd: string, file: string, content = file) {
  writeFileSync(join(cwd, file), content);
  git(["add", "."], cwd);
  git(["commit", "-q", "-m", file], cwd);
  return git(["rev-parse", "HEAD"], cwd);
}

let root: string;
let seed: string;
let repo: string;
let feature: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "feature-sync-"));
  const origin = join(root, "origin.git");
  seed = join(root, "seed");
  repo = join(root, "work", "project");
  feature = join(root, "work", ".worktrees", "project", "001-thing");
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
  git(
    [
      "worktree",
      "add",
      "-q",
      "--no-track",
      "-b",
      "001-thing",
      feature,
      "origin/main",
    ],
    repo,
  );
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const sync = (cwd = feature) => sh(["bun", script], cwd);
const advanceMain = (file: string, content = file) => {
  const head = commit(seed, file, content);
  git(["push", "-q", "origin", "main"], seed);
  return head;
};

describe("feature:sync", () => {
  test("rebases the branch on the updated origin/main and installs", () => {
    commit(feature, "work");
    const latest = advanceMain("second");

    const result = sync();
    expect(result.code).toBe(0);
    expect(git(["rev-parse", "HEAD~1"], feature)).toBe(latest);
    expect(git(["log", "-1", "--format=%s"], feature)).toBe("work");
    expect(git(["rev-parse", "--abbrev-ref", "HEAD"], feature)).toBe(
      "001-thing",
    );
    expect(existsSync(join(feature, "installed"))).toBe(true);
  }, 60_000);

  test("refuses with uncommitted changes and leaves the branch alone", () => {
    const before = commit(feature, "work");
    advanceMain("second");
    writeFileSync(join(feature, "work"), "changed");

    const result = sync();
    expect(result.code).not.toBe(0);
    expect(result.err).toContain("uncommitted changes");
    expect(git(["rev-parse", "HEAD"], feature)).toBe(before);
    expect(existsSync(join(feature, "installed"))).toBe(false);
  });

  test("refuses with untracked files", () => {
    const before = git(["rev-parse", "HEAD"], feature);
    advanceMain("second");
    writeFileSync(join(feature, "new-file"), "new");

    const result = sync();
    expect(result.code).not.toBe(0);
    expect(result.err).toContain("uncommitted changes");
    expect(git(["rev-parse", "HEAD"], feature)).toBe(before);
  });

  test("refuses on main", () => {
    const result = sync(repo);
    expect(result.code).not.toBe(0);
    expect(result.err).toContain("refusing to rebase main");
  });

  test("aborts a conflicting rebase and leaves the branch unchanged", () => {
    const before = commit(feature, "shared", "feature");
    advanceMain("shared", "main");

    const result = sync();
    expect(result.code).not.toBe(0);
    expect(result.err).toContain("aborted");
    expect(git(["rev-parse", "HEAD"], feature)).toBe(before);
    expect(git(["status", "--porcelain"], feature)).toBe("");
    expect(
      sh(["git", "rev-parse", "--verify", "--quiet", "REBASE_HEAD"], feature)
        .code,
    ).not.toBe(0);
  });
});
