# Validation guide

Use disposable installations, databases, ports and supervisor units. The test
suite uses no real provider credentials or model calls.

1. Run `bun run check:fast`, `bun run check` and the focused integration tests
   below for the pull request. The merge queue runs the full
   `bun run test:integration` suite once on the rebased head before merge.
   See [How we work](../../docs/contributing/how-we-work.md) for the check commands.
2. The integrated `apps/cli/test/integration/installed-release.test.ts` bootstraps
   from a compiled package, creates and signs in an account, applies a candidate
   migration, then proves transactional failure recovery with a broken migration.
   It verifies the selected package, retained account, migration history, absence
   of partially created schema, and a `pg_restore -l` check of the PostgreSQL dump
   for each attempted upgrade.
3. The `systemd-disposable` tests exercise persistent hold and restart under a
   disposable systemd user unit and refusal of a transient unit. The Runner queue
   tests verify active work finishes during drain and is cancelled only on force.
4. Build the two archives with `release-build.ts`, `release-manifest.ts` and
   `release-archive.ts`, then join and verify them with `release-index.ts`. The
   publisher tests use a synthetic release target and check draft ordering,
   integrity, failed uploads and idempotent retries. Only `main` can publish.
5. Break each critical invariant in a disposable working copy, run its targeted
   regression, and restore it before the final check.

Mutation evidence, December 14: each targeted test passed before and after the
mutation and failed when the change was planted. CI-001 skipped workspace
validation under force; CI-002 skipped the previous database-history check;
CI-003 passed drain as the active attempt's cancellation; and CI-004 ignored
the failed health probe.

Packaging evidence, December 14: local builds produced the arm64 Mach-O and
x86-64 baseline ELF archives (268 MiB and 341 MiB) and joined them in a verified
index. On native x86-64 in a disposable Ubuntu container with no network, the
CLI, Studio, Orchestrator, Studio web and database preparation entry points
passed their smoke checks. A separate native Ubuntu installation under systemd
bootstrapped from the archive, created an account, signed in and served Studio web;
its PostgreSQL, ports and service units were disposable. Colima's amd64 emulation had inconsistent Bun
execution; the native smoke does not prove startup on the production CPU.

Focused integration evidence, December 15: 46 tests passed in eight files.
The installed CLI preserved the account through migration, recovered the
previous package after an intentional SQL failure and listed both retained
dumps with `pg_restore -l`.

The public interface and operator commands are in
[Distribution and upgrade](../../docs/architecture/distribution.md).
