# Research: Fact Log Reads

## Existing sequential reader

The local prototype `bun -e` checked that `apps/orchestrator/src/main.ts`
does not provide a `validate` option. Direct reading confirmed that its
`createReader` invocation uses the default. The reader in
`packages/fact-log/src/app/reader.ts` invokes `readEvent` by default, refuses
before handling, and rolls back the reader transaction.

Decision: reuse the contract's validation and conversion for artifact history.
The alternative, projecting raw rows, is the defect in the requested scope.

## Storage ownership

The fact-store adapter already owns fact inserts and sequential reads. The
component adapters perform the three remaining production SQL operations.
Decision: extend the existing store rather than add a second port or package.
The fake and real adapter share a contract suite.

## Failure handling

The maintainer approved stopping and reporting without committing effects or advancing
past the offending event. Contract refusals are values
under `docs/architecture/code.md`; propagate them to the transaction boundary,
not as disguised success. The watcher must not hide the failure or retry it as
an ordinary transient error.
