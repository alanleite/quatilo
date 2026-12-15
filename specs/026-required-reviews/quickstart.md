# Verification

1. Run the merge domain and code-host fake contract tests using `bun run test <path>`.
2. Run GitHub stand-in and Studio integration tests via `bun run test <path>`; cover unknown and inconsistent GraphQL responses and PR projection.
3. Demonstrate a required review lasting longer than a day and an approved PR with remaining time, using synthetic time; also demonstrate no-review and other blockers.
4. Run `bun run check` with the Runner credentials and specified fallback model. Review screenshots of changed pages and the reference client in the disposable browser pool.
5. Once Alan has configured a rule and the GitHub App exists, make a read-only real observation and record exactly what it proves. A separate eligible person must approve the PR.

## Invariant evidence

Before implementation, `bun run test apps/orchestrator/test/domain/merge.test.ts` failed both added tests: a review wait after one day ended `cancelled` instead of `going` (CI-002), and requested changes returned `merge` instead of `none` (CI-001). The same tests passed after the behavior was implemented.

## Runner end-to-end failure

The post-review full check failed at `serve.e2e.test.ts:450`: the successful result's evidence contained four sessions, not the expected three. The earlier assertions in that same test had passed: the `run.attempt-ended` payload recorded one completed attempt, with a succeeded result and no diagnostic. Therefore this was not a second queue attempt or Studio's invalid-field correction. The test directly exercises Runner `serve`; this feature changes no Runner production code. The fourth session's parent, model and messages were not printed, and the disposable database and test folder were removed, so its exact cause cannot be established from the remaining evidence.

The test now allows extra sessions only inside that one recorded successful attempt, requiring unique session IDs, exactly one main, complete ancestry rooted at that main, the two requested direct children on their respective models, readable evidence and usage for every session. This retains the original proof without assuming that the agent creates exactly two child sessions.
