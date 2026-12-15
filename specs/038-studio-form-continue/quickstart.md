# Validation guide

1. Use the feature worktree and synthetic fixtures only; do not use real
   workspaces, staging, Prod, provider credentials or model calls.
2. Run focused tests with `bun run test <path>` for Studio domain and API,
   the relevant store contract and Studio web rendering. Cover all combinations
   of skills and rule declaration, including roles, required fields, competing
   and stale writes, and counted versus non-counting snapshots.
3. For each critical invariant in the plan, temporarily break the relevant
   behavior, observe its focused test fail, restore it and observe the test pass.
4. Run `bun run check` with disposable Docker infrastructure and the pinned
   test image. It must complete in 480 seconds; record its summary and timing.
5. Inspect the unchanged Studio web code path or deterministic rendering test
   and report whether it shows approval on a skill-free step with inputs.
   Capture the unchanged app navigating a synthetic artifact with a skill-free
   form and a no-rule step, including the missing approval button.
6. Capture and review every changed documentation page in the disposable browser
   pool, following the project's visual review procedure.
