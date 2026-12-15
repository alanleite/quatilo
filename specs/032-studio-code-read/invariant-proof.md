# Critical invariant proof

CI-001, 2026-12-09: `bun test apps/runner/test/app/code-run.test.ts -t 'prepares selected base files'`.

- Changing the repository mount to writable made the test fail: expected `readOnly` true, received false.
- Letting a read request enter the publication block made the test fail: expected zero commit calls, received one.
- Both mutations were restored. The focused test must pass on the restored code.
