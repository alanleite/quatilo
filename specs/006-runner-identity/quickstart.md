# Quickstart: validating Runner identity and cleanup at start

## Prerequisites

As for spec 005: the development PostgreSQL (`bun run db:up`), `DATABASE_URL` as in `.env.example`, Docker with the session image (`bun run runner:image`), and `RUNNER_TEST_AI_CREDENTIALS` naming the test credentials folder. Never point a test at the staging database.

## Fast

```bash
bun run check:fast
```

Covers the name's rule and default, the claimer's format, the actor and holders of every Runner fact, the leftover labels, the `cleanUp` use case and the name lock's refusal on fakes.

## Against PostgreSQL, no Docker

```bash
bun test packages/work-queue/test/integration
bun test apps/runner/test/integration/two-runners.test.ts
```

The second test is the proof that two Runners on one queue record different names per attempt (research R9).

## Against Docker

```bash
bun test apps/runner/test/integration/clean-up.test.ts
bun test apps/runner/test/integration/name-locks.contract.test.ts
```

The first is the proof that cleanup never touches another Runner's container, a `run-step` container or an old one.

## End to end

```bash
bun test apps/runner/test/integration/serve.e2e.test.ts
```

Adds the SIGKILL restart and the same-name refusal, with no model call.

## Merge gate

```bash
bun run check
```

Exit code 0, with its summary pasted in the pull request.
