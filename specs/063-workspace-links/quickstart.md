# Verify workspace links

Run the disk adapter regression:

```sh
bun run test:integration apps/runner/test/integration/run-folders.contract.test.ts
```

With Docker and the integration lock held, run the real session-container test:

```sh
bun run test:integration apps/runner/test/integration/run-as-user.test.ts
```

Both use only synthetic sentinel values. The integration command uses its own
disposable infrastructure, not a shared or production database.
