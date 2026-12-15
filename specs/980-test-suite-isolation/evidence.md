# Evidence

- Before the split, `bun run test:fast` passed 2,648 tests in 175 files in
  6.09 seconds on macOS.
- `bun run test:integration` passed 561 tests in 89 files in 190.1 seconds on
  macOS with disposable Docker infrastructure and the scripted provider, under
  its 480-second budget. An earlier run exposed a nested-runner regression; it
  was fixed, its two focused tests passed, and the suite was rerun successfully.
- The Linux offline `bun run check` passed 2,635 synthetic tests in 172
  files plus three pstack model tests in one file, in 22.3 seconds of a
  480-second budget. The container used `--network none` with no Docker socket;
  dependencies were installed in the Linux copy before that run.
- CI-001: in a separate temporary copy, replacing the guard's return value with
  an empty list made the planted-infrastructure test fail.
- CI-002: in a separate temporary copy, replacing the integration partition
  with an empty list made the classification test fail.
- `bun run docs:check` passed and the changed Build status page was reviewed in
  a disposable browser. The screenshot was exported before release as
  `browsercapture-1797011506998.png`.

The deterministic guard catches the direct import and network forms it checks;
it is not an isolation boundary for arbitrary subprocesses, dynamic code or
complex nested template interpolations.
GitHub Actions was not enabled or executed; `gh workflow list --all` showed
both Check and Deploy docs disabled manually.

The post-converge code review used `openai/gpt-6.1-sol` and
`claude-agent/sonnet`. Neither reported a blocker or high finding. Their
medium findings on option values, common Docker command forms and network
calls in template interpolations were fixed with regression tests. The review
also led to blocking direct DNS and HTTP/2 imports. The suggestion to reject
`_test_extra.ts` was not adopted: Bun's own discovery help names `_test_`.
The no-Git Runner compatibility question remains follow-up T017.
