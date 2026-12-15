// Usage: bun run feature:start <branch>
// Creates <repo-parent>/.worktrees/<repo-name>/<branch> on a new branch from an
// updated origin/main, with no upstream, and runs bun install there so the Git
// hooks work. The branch must start with a three-digit spec number (NNN-).
// Refuses when the branch or the folder already exists, or when a local or
// origin branch already uses the same number.
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";

function fail(message: string): never {
  console.error(`feature:start: ${message}`);
  process.exit(1);
}

function git(args: string[], cwd = process.cwd()) {
  const result = Bun.spawnSync(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    ok: result.exitCode === 0,
    out: result.stdout.toString().trim(),
    err: result.stderr.toString().trim(),
  };
}

function run(command: string[], cwd: string) {
  const result = Bun.spawnSync(command, {
    cwd,
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  });
  if (result.exitCode !== 0)
    fail(`${command.join(" ")} failed in ${cwd} (exit ${result.exitCode})`);
}

const branch = process.argv[2];
if (!branch || process.argv.length > 3)
  fail("usage: bun run feature:start <branch>");
if (!git(["check-ref-format", "--branch", branch]).ok)
  fail(`"${branch}" is not a valid branch name`);
if (branch === "main") fail("refusing to create a worktree for main");
const number = /^(\d{3})-./.exec(branch)?.[1];
if (!number)
  fail(
    `"${branch}" must start with a three-digit spec number, such as 003-name`,
  );

const commonDir = git([
  "rev-parse",
  "--path-format=absolute",
  "--git-common-dir",
]);
if (!commonDir.ok) fail("not inside a Git repository");
const repository = dirname(commonDir.out);
const folder = join(
  dirname(repository),
  ".worktrees",
  basename(repository),
  branch,
);

if (existsSync(folder)) fail(`folder ${folder} already exists`);
if (git(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]).ok)
  fail(`branch ${branch} already exists`);

const fetch = git(["fetch", "origin", "main"], repository);
if (!fetch.ok) fail(`git fetch origin main failed: ${fetch.err}`);
if (
  git(["show-ref", "--verify", "--quiet", `refs/remotes/origin/${branch}`])
    .ok ||
  git(["ls-remote", "--exit-code", "--heads", "origin", branch], repository).ok
)
  fail(`branch ${branch} already exists on origin`);

const local = git(
  ["for-each-ref", "--format=%(refname:short)", "refs/heads"],
  repository,
);
const remote = git(["ls-remote", "--heads", "origin"], repository);
if (!local.ok || !remote.ok)
  fail(`could not list branches: ${local.err || remote.err}`);
const sameNumber = [
  ...local.out.split("\n"),
  ...remote.out.split("\n").map((line) => line.split("\trefs/heads/")[1] ?? ""),
].filter((name) => name.startsWith(`${number}-`));
if (sameNumber.length > 0)
  fail(
    `spec number ${number} is already used by ${[...new Set(sameNumber)].join(", ")}; pick the next free number`,
  );

const add = git(
  ["worktree", "add", "--no-track", "-b", branch, folder, "origin/main"],
  repository,
);
if (!add.ok) fail(`git worktree add failed: ${add.err}`);

run(["bun", "install"], folder);

if (git(["rev-parse", "--abbrev-ref", `${branch}@{upstream}`], folder).ok)
  fail(`branch ${branch} unexpectedly has an upstream`);

console.log(`Worktree ready: ${folder}`);
console.log(`Branch ${branch} starts at origin/main with no upstream.`);
console.log(`Push it with: git -C ${folder} push -u origin ${branch}`);
