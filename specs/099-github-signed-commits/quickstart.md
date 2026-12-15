# Verify signed commits

Run `bun run check` and `bun test apps/runner/test/integration/repositories.contract.test.ts`. The focused test uses local Git and the code-host stand-in to check that a verified detached commit with matching tree and parents can be pushed and a refusal leaves the artifact ref unchanged. The existing Runner App credentials are not needed. The live evidence uses a private sandbox and the GitHub Actions App token, as recorded in [research](research.md).
