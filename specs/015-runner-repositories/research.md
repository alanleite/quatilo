# Research: The Runner works across repositories

Each entry is a decision this plan takes, why, and what was rejected. Facts about Git are from Git 2.39 on the development machine (`git version 2.39.5`), checked by the adapter's integration tests, not from memory.

## R1. The request names the branch; the Runner reads the repositories

**Decision**: The step request's optional `code` carries the whole branch name and `prepare` (`continue`, `update`, `from-scratch`). The Runner reads every repository from the `services/` of its own workspace when it validates a code request.

**Why**: The lead's description, and spec 016 (the Orchestrator) names the branch `quatilo/<artifact id>` and expects the Runner to take it as given. The Runner already reads its workspace to check the skill, so reading `services/` adds no new access. One enum instead of two flags, because updating with the base and starting from the base exclude each other.

**Rejected**: Listing repositories in the work item: the Orchestrator would then need the services to build every request, and the queue's payload would duplicate the workspace.

## R2. The services format is shared in `packages/contracts`

**Decision**: `packages/contracts/src/domain/workspace/services.ts` holds the Zod schema of a service file and `validateServices(files)`, a pure function over already-parsed files that returns the services or every problem. YAML parsing (`js-yaml`, already Studio's) and the disk stay in the Runner's composition.

**Why**: The Runner and the Orchestrator read the same files (spec FR-003); decisions.md already places in `packages/contracts` the schemas several components use (the Runner's step request and result). It is a versioned format (`version: 1`) with no business logic.

**Rejected**: A new `packages/workspace` package: added complexity for five fields. A copy in each component: the two would drift.

## R3. Two new ports: `Repositories` and `CodeHost`

**Decision**:

- `Repositories` (Git): `prepare`, `commit`, `push`. The real adapter runs the `git` command; the fake keeps remotes and working trees in memory. One contract suite runs on both, on local bare repositories for the real one.
- `CodeHost`: `ensurePullRequest`, which finds the open pull request from the branch to the base or opens one. The real adapter is GitHub's REST API; the fake keeps pull requests in memory. The contract suite runs on the fake and, for the adapter, against a local stand-in of GitHub's two endpoints, since tests never reach GitHub.

**Why**: code.md puts Git and HTTP behind ports with a fake and a contract suite. Splitting commit from push lets the pure domain decide whether to push (R7) and lets the use case commit every repository before pushing any (R8).

**Rejected**: A Git library: the `git` command is what every machine has, needs no new dependency, and is what Git's own tests describe.

## R4. Working trees without Git metadata

**Decision**: For each repository the run folder holds `repos/<id>/`, the working tree, and `git/<id>/`, its Git data, a repository initialised bare and used with both `--git-dir` and `--work-tree` on every command. Each `repos/<id>/` is mounted on its own at `/run/repos/<id>`, so the session cannot rename or replace a working tree's root, which is a mount point inside the container; `git/` is never mounted. After the session, before any Git command, the adapter also checks with `lstat` that each root is still a real directory, so a root replaced by a link to a folder on the machine is never read. No `.git` file or folder is ever written in a working tree, since Git never checks out a path named `.git`.

**Why**: The session sees files only (Clarifications); the Git data stays next to the working tree for the commit after the session, outside every mount.

**Rejected**: `git worktree` and `--separate-git-dir`, which both write a `.git` file into the working tree.

## R5. The cache: one bare clone per repository, objects shared by alternates

**Decision**: `cacheFolder/<first 32 hex of sha256(repository)>.git` is a bare repository with `gc.auto=0`. To prepare, the adapter:

1. `git ls-remote <repository> refs/heads/<base> refs/heads/<branch>`: whether each exists.
2. Fetches only those refs into names unique to the run, `refs/quatilo/<run>/base` and `refs/quatilo/<run>/branch`, with `--no-write-fetch-head`, then reads the commits they point to: these are the heads the attempt prepared (R6).
3. Updates `refs/heads/<base>` and `refs/heads/<branch>` in the cache, best effort, so the next fetch negotiates from them, then deletes the run's refs.
4. Initialises the run's Git data with the cache's objects as its alternate (`objects/info/alternates`), so nothing is copied, and checks out the start commit, detached.

**Why**: A preparation fetches only what is new (spec FR-010). Refs unique to each run keep runs that prepare the same repository at once from fighting over a ref lock; Git writes objects safely in parallel; `--no-write-fetch-head` avoids a shared `FETCH_HEAD`. `gc.auto=0` keeps objects a run still uses through the alternate from being pruned.

**Rejected**: A lock around the cache: a crashed holder blocks every run. Fetching by commit id: servers need an option for it.

## R6. The head an attempt may push on

**Decision**: The prepared head of a repository is the commit `refs/quatilo/<run>/branch` pointed to after the fetch, or "absent" when `ls-remote` found no branch. The push is `git push --porcelain --force-with-lease=refs/heads/<branch>:<prepared head or empty> <repository> <commit>:refs/heads/<branch>`: the remote accepts it only if its branch is still at that commit, or still absent for an empty value, and refuses it with `stale info` otherwise, which the adapter reports as `moved`.

**Why**: The check happens on the remote at the moment of the push (spec FR-014, CI-002): nothing between a read and a write. The same option allows the non-fast-forward push that starting from scratch needs.

**Rejected**: Reading the remote head before pushing: another push can land between the read and the push.

## R7. What changed, the commit, and whether to push

**Decision**: After the session the adapter first checks the root (R4), then walks the working tree without following links and collects every entry named `.git` in any letter case; it refuses with `invalid` when any of them is outside the paths the repository's ignore rules exclude, asked of `git check-ignore --stdin` (spec FR-019). Git skips such entries silently when it stages, so only a walk sees them; one in an ignored folder, such as a dependency a session installed, is never staged. Then it runs `git add -A`. It commits when the index differs from the checked-out commit or a merge is in progress (R9), with `--no-verify`; otherwise it reports `unchanged`. It returns the head either way, and whether the head holds commits the base's head does not (`git rev-list --count <base head>..<head>`). The use case commits every repository before pushing any (R8), so a `.git` in one stops every push. The pure domain then pushes when the head differs from the prepared head, or, where the branch did not exist, from the base's head.

| Prepared | Session | Head | Pushed |
| -------- | ------- | ---- | ------ |
| Branch absent, from the base | No change | Base head | No |
| Branch absent | Changes | New commit on the base | Yes, creating the branch |
| Branch at H | No change | H | No |
| Branch at H | Changes | New commit on H | Yes |
| `from-scratch`, branch at H | No change | Base head | Yes: the branch is replaced (spec FR-015) |
| `from-scratch`, branch at H | Changes | New commit on the base | Yes |
| `update`, branch at H, base merged | No change | Merge commit | Yes |

A pull request is ensured (R11) for every repository whose branch exists after the pushes and holds commits its base does not, pushed in this attempt or not: so a retry with no change still opens a pull request an earlier attempt could not, and a branch reset to the base by `from-scratch` gets none, since GitHub refuses a pull request with nothing to merge.

**Why**: One rule covers every row; Git's ignore rules apply because `git add -A` follows them; a symbolic link is committed as a link and never followed.

## R8. Order after the session

**Decision**: Only when the observation says the run succeeded so far (session finished, container gone, output collected) and no cancel came: commit every repository; if any commit fails or is refused, push nothing. Then push each repository that needs it, in the services' order, stopping at the first refusal or failure, and checking the cancel, which a lost lease also raises, before each push: a push already started finishes, no further push starts. Then ensure the pull requests of R7.

**Why**: A nested repository in any working tree stops everything before the first push. Pushes across repositories are not atomic (spec Assumptions); each one is a fact (spec FR-018), so a partial push is recorded and the next attempt prepares from it.

## R9. Update and conflicts

**Decision**: For `update` where the branch exists and does not already contain the base's head, `git merge --no-commit --no-ff <base head>`. Exit 0 or 1 with unmerged paths are both preparations; the unmerged paths, from `git diff --name-only --diff-filter=U`, go to `repositories.json`. Any other failure is `repository-failed`. After the session, `git add -A` stages whatever the session left, and the commit concludes the merge with the two parents (R7).

**Why**: One commit per step (spec FR-013) holds the merge and the session's edits; the Runner never judges conflict markers left in a file.

## R10. Git's environment

**Decision**: Every Git command runs with `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_TERMINAL_PROMPT=0`, `GIT_ALLOW_PROTOCOL=file:https:ssh`, `GIT_SSH_COMMAND="ssh -o BatchMode=yes"`, `LC_ALL=C`, author and committer from the Runner (`Quatilo Runner`, `<name>@runner.quatilo.invalid`), `-c core.hooksPath=/dev/null -c commit.gpgsign=false -c core.autocrlf=false -c core.fsmonitor=false -c gc.auto=0`, only `PATH` and `HOME` inherited, and a ten-minute limit per command; a cancel signal kills a running command. For an HTTPS repository, the token goes as `http.<scheme>://<host>/.extraHeader` = `AUTHORIZATION: basic <base64 of x-access-token:token>` through `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_0` and `GIT_CONFIG_VALUE_0`, environment variables of that one process: never a command line, a URL or a file.

The token is read from its file when a command reaches a remote (`ls-remote`, `fetch`, `push`), never stored. These rules need Git 2.32 (`GIT_CONFIG_GLOBAL`; `GIT_CONFIG_COUNT` is 2.31, `--no-write-fetch-head` 2.29), so a Runner with `code` configured reads `git --version` at start and refuses an older one with exit code 2.

**Why**: Spec FR-021 and FR-022: the machine's Git configuration, hooks, signing and credential helpers change nothing; nothing hangs on a prompt; `GIT_ALLOW_PROTOCOL` keeps a service's `repository` from naming a transport that runs a command, such as `ext::`. The header form is how GitHub takes a token over HTTPS; it is not exercised against GitHub by any test (spec Assumptions).

## R11. GitHub's pull requests

**Decision**: `ensurePullRequest` takes owner and repository from the last two path segments of the repository, without `.git`, for an HTTPS URL, an SSH address or a path. It lists `GET {apiUrl}/repos/{owner}/{repo}/pulls?state=open&head={owner}:{branch}&base={base}`; with none, `POST {apiUrl}/repos/{owner}/{repo}/pulls` with `title`, `head`, `base` and `body`; a `422` answer lists again and reports what it finds, or fails. Headers: `Authorization: Bearer <token>`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`, `User-Agent: quatilo-runner`; thirty seconds per request. The token is read from the file at each call. Title `Quatilo: <branch>`; body naming the run and attempt.

**Why**: The minimum the Runner needs (orchestrator.md: the Runner opens, the Orchestrator reads state and merges). A `422` covers a pull request someone opened meanwhile.

## R12. The paid budget

**Decision**: No new paid request (spec FR-024). The existing paid `run-step` run ("the simple run") becomes a code run: same single bash call, now also running a script that edits the working tree and writes `outcome.json`, and the probe also reports `/run/repos`, Git metadata and whether the token's value is readable; every check it makes today stays. The other paid `run-step` runs and the paid `serve` run stay artifact sessions in real containers. Its remote is a local bare repository and its code host a local stand-in of GitHub's endpoints. Every other new end-to-end case stops before a model is called.

**Why**: The ceiling of 60 is close (about 55 today); the code path needs one real container to prove CI-003, and the simple run already pays for one.

## R13. Validation order

**Decision**: A code request is checked, in order: the request's schema; then, in the command's workspace checks next to the skill's, the configuration has `code`, `services/` reads and validates, at least one service, and the branch differs from every base branch. Any problem is `request-invalid` (exit 2 with `run-step`). The services read in that check are passed to the run, so the run uses exactly what was validated.

## R14. Where the time goes

**Decision**: Preparation happens after the run has its place and counts in its timeout, checked between repositories. Publishing after a finished session is not bounded by the session's timeout, only by each Git command's and request's limit, so a session that finished just in time is not lost.
