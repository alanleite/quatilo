# Research: Independent test suites

## Existing split

`bun run test:fast` excludes `integration` directories and passed 2,648 tests
in 175 files in 6.09 seconds on the Mac. The existing full test command starts
Docker and PostgreSQL through `scripts/synthetic-session/run.ts`.

Two fast files also attempt loopback database connections:
`scripts/db-recreate.test.ts` and `packages/fact-log/test/integration-suite.test.ts`.
Their infrastructure cases must move to integration without removing tests.

## Offline proof

A first attempt with `oven/bun:1.4.5` and a mounted macOS `node_modules` failed:
the image had no Git and its Linux binaries did not match the host dependencies.
Prepare Linux dependencies and Git before switching off the network for the proof.

## Guard

Reuse the repository's folder convention and deterministic source checks.
Reject direct infrastructure imports and network calls in synthetic tests and
their helpers. This is an accidental-regression guard, not a security sandbox:
indirect calls through arbitrary subprocesses or dynamically constructed code
are not a confinement guarantee. The offline run separately verifies the
current suite has no external services.
