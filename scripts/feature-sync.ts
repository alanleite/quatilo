// Usage: bun run feature:sync
// Updates the current feature worktree: fetches origin/main, rebases the
// current branch on it and runs bun install. Refuses on main, on a detached
// HEAD and when there are uncommitted changes, including untracked files. When
// the rebase stops on a conflict it is aborted, leaving the branch as it was.
function fail(message: string): never {
  console.error(`feature:sync: ${message}`);
  process.exit(1);
}

function git(args: string[]) {
  const result = Bun.spawnSync(["git", ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    ok: result.exitCode === 0,
    out: result.stdout.toString().trim(),
    err: result.stderr.toString().trim(),
  };
}

if (process.argv.length > 2) fail("usage: bun run feature:sync");

const worktree = git(["rev-parse", "--show-toplevel"]);
if (!worktree.ok) fail("not inside a Git repository");
const branch = git(["symbolic-ref", "--quiet", "--short", "HEAD"]);
if (!branch.ok) fail("HEAD is detached; check out the feature branch first");
if (branch.out === "main")
  fail("refusing to rebase main; update the main checkout with git pull");

const changes = git(["status", "--porcelain", "--untracked-files=all"]);
if (!changes.ok) fail(`git status failed: ${changes.err}`);
if (changes.out !== "")
  fail(
    `uncommitted changes in ${worktree.out}; commit or remove them first:\n${changes.out}`,
  );

const fetched = git(["fetch", "origin", "main"]);
if (!fetched.ok) fail(`git fetch origin main failed: ${fetched.err}`);

const rebase = git(["rebase", "origin/main"]);
if (!rebase.ok) {
  git(["rebase", "--abort"]);
  fail(
    `rebase on origin/main stopped on a conflict and was aborted; ${branch.out} is unchanged. Rebase by hand:\n${rebase.out}\n${rebase.err}`,
  );
}

const install = Bun.spawnSync(["bun", "install"], {
  cwd: worktree.out,
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
});
if (install.exitCode !== 0)
  fail(`bun install failed in ${worktree.out} (exit ${install.exitCode})`);

console.log(`${branch.out} is rebased on origin/main and installed.`);
console.log(
  "If the branch was already pushed, push it with: git push --force-with-lease",
);
