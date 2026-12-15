---
name: quatilo-verify
description: Run and interpret Quatilo's deterministic checks, tests and site visual review.
---

# Quatilo verification

- Run `bun run check:fast` frequently and before committing. It excludes tests in `integration` directories and the docs build.
- Before delivery, run the focused integration tests of what changed, such as `bun run test:integration <file>`; a docs-only change needs only `bun run docs:check`. The complete `bun run check` and integration suite are not required locally: GitHub Actions runs both as the required `check` job, and the merge gate is that job green on the pull request's head commit. See `docs/contributing/how-we-work.md`.
- Summarize the local checks in the pull request, including test and file counts and the commit, and link the green `check` run.
- Read the first failed command and its diagnostic, fix the cause, then rerun the relevant focused script and the full check. A missing or failing check is not success.
- When `lint` or `architecture:check` fails on a code rule, fix the code to follow `docs/architecture/code.md`; never weaken the rule or the check to pass.
- Integration tests cover adapters against real infrastructure; domain and use cases use fakes. `bun run test:integration` starts disposable PostgreSQL containers and removes them at the end; pass a path to run one integration file. Tests never use a supplied database. The shared development database is for work by hand only: never stop or recreate it for a test.
- Integration needs Docker and the pinned image from `bun run runner:image`, but no provider credentials. Runner and Studio end-to-end sessions use a scripted local provider inside real OpenCode containers with blocked external egress; unexpected requests fail the run. No real model or paid provider enters either suite. Scripted sessions do not prove live provider behavior.
- `bun run test:integration:db` runs the PostgreSQL subset that does not need to create containers. Without Docker, it requires PostgreSQL 17 binaries on `PATH` and creates its own disposable local clusters.
- For site changes run `bun run docs:check` and capture and visually review every affected page before reporting completion. Save captures in `.openchamber/screenshots/` at the root of the session's directory, which is the feature's worktree when the session runs there: the folder is ignored by Git, and the browser tools write files only inside the session's workspace root, refusing other paths such as a temporary directory or another worktree. Name each file after its page, such as `how-we-work.png`, and never commit captures.
- Report commands, results, evidence and anything not verified. Do not approve work for a person.
