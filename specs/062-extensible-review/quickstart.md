# Verify the Pilot Visual Review

1. Run `bun run check:fast` and `bun run check` in the feature worktree.
2. Under the shared integration queue, run `bun run test:integration` against disposable PostgreSQL and scripted Runner sessions. Check anchor storage/readback and the version-file HTTP adapter through the same suites used on their fakes.
3. In an ephemeral disposable browser, open the Studio Web review fixture with one HTML field, a numbered version and an ordinary comment. Pick a point, type and submit a comment, refresh, then open a historical version. Verify that the current and historical pins match their own files and that the ordinary comment stays visible. Capture the review, point composer and history.
4. Use the isolated fixture's static marker and harmless counter requests to check that no frame code runs, local and external resources are blocked, and the preview stays isolated. Capture proof that the static content displayed.
5. Capture and review the changed status page. Record evidence, including the critical-invariant negative controls, in the PR.

## Critical-invariant evidence

- CI-001: bypassing validation for the recorded schema made the synthetic input test accept a string that only the new catalog allowed. The expected `invalid-value` was missing.
- CI-002: replacing exact-file membership with a check for any version file made the synthetic comment test accept a path that belongs only to the earlier version. The expected `not-found` was missing.
- CI-003: the fixture in a disposable browser rendered the checkout in an opaque, fixed 768 × 512 frame with no script marker or resource requests. An unrestricted control frame executed its marker script and made both harmless fixture requests. The production frame kept the same viewport after a window resize.

The walkthrough in a disposable browser verified click and keyboard selection, save and reload, readable plain and unknown-anchor comments, stale draft refusal and the saved pin in read-only history. The review, composer, history, Studio architecture and Build status captures were reviewed.
