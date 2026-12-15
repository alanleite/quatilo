# Quickstart: The Orchestrator, up to the merge

## Prerequisites

Docker and Git on the machine: `bun run test` starts its own disposable PostgreSQL for each run.

## Fast

```bash
bun test apps/orchestrator/test --path-ignore-patterns '**/integration/**'
```

Expected: the domain decisions (listeners, approval, outcome, next step, merge), the use cases with the fakes and the contract suites on the fakes pass.

## Integration

```bash
bun run test apps/orchestrator/test/integration
```

Expected:

- The contract suites of OrchestratorStore, WorkRequests, Facts, ContentStore, Workspace, Clock and Ids pass on their real adapters, and CodeHost's on the GitHub adapter against the local stand-in.
- `orchestrator.e2e.test.ts`: Studio's process on a fixture workspace; two people approve the form steps `spec` and `plan` of `change`; the Orchestrator's process starts `implement`; the test plays the Runner over two local bare repositories, `api` and `web` (which depends on `api`); the stand-in merges `api` then `web`; the run's facts end with `execution-run.finished`. Then the failure paths, each on its own artifact: a validation failing once and returning, a limit exhausted, a step needing a decision, a stale approval, a conflict sent back with `prepare: update`, a lost merge answer, and a partial merge stopped for a person.

## The process by hand

```bash
DATABASE_URL=postgres://quatilo_components:quatilo_components@127.0.0.1:55432/quatilo \
  bun apps/orchestrator/src/main.ts serve --workspace examples/workspace
```

It writes on standard error that it reads facts from a position and watches merges; Ctrl-C stops it with exit code 0.
