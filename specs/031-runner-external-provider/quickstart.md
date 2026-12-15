# Validation

Run `bun run test:fast`, `bun run check:fast` and `bun run docs:check`. The fake
tests must demonstrate model discovery, failure, timeout and cancellation with
no model call. Review screenshots of every changed documentation page.

Before merging, run the full check with the Runner test credential folder and
`RUNNER_TEST_GO_MODEL=openrouter/z-ai/glm-5.3-flash`.
