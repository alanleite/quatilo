# Validation

Run `bun run check:fast` to check contracts, flow parsing, round dispatch, Runner request validation, repository preparation and mount decisions. Run the existing repository contract suite against local Git via `bun run test apps/runner/test/integration/repositories.contract.test.ts`. The final gate is `RUNNER_TEST_AI_CREDENTIALS=<credentials-folder> bun run check`, with Docker and the pinned image available. When OpenCode Go is at its limit, How we work documents the optional `RUNNER_TEST_GO_MODEL` override.
