# Research

## Existing contract path

Decision: reuse the existing Studio process and HTTP adapter for contract
coverage, adding integration-only cases where needed.

Rationale: `bun run test:integration apps/studio-web/test/integration/studio-api.contract.test.ts`
ran 21 tests with 98 assertions in 10.4 seconds, using disposable databases.
The shared suite already covers all adapter routes but does not prove successful
retry and restart or all essential response shapes.

Alternatives: a shared production schema would change architecture and behavior;
handwritten response stubs would not exercise the real server.
