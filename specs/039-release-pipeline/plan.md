# Implementation Plan: Distribution and upgrade

**Branch**: `039-release-implementation` | **Spec**: [spec.md](./spec.md)

## Design

1. Compile platform executables with Bun and embed web and dashboard assets. Copy
   V0 and migration SQL from the existing `db-prepare` registry into the bundles.
   The release index binds both archives and their file manifests to one commit.
2. Build both platforms on `main`. In a separate publication job, upload to a
   draft, verify its assets and publish it without overwriting a prior release.
   The private GitHub API establishes the distribution trust boundary. Leave the
   independent Ed25519 verifier unused.
3. Bootstrap from an operator-trusted index and archive. `quatilo install` creates
   new local state, stages the bundle in a private version directory, prepares
   the database through spec 040 and registers user services whose programs point
   through `current`. Keep the existing foreground `quatilo up` path.
4. Upgrade by verifying the release and validating its workspace before the stop.
   Hold the Runner through its local socket and the supervisor. Hold automatic
   restart during the change; dump the installation's PostgreSQL, run the staged
   `db-prepare` and switch the pointer atomically. Health and recovery are
   explicit. Recheck the previous package's database history before any rollback.
5. Exercise port contracts, selected failure mutations, both platform builds and
   a disposable installed upgrade with a transactional migration failure.

## Constitution check

The CLI owns installation decisions; the database runner owns the transactional
history; the Runner owns claims and cancellation. The feature neither changes
company flows nor bypasses GitHub approvals. It refuses unknown states, makes the
dump and committed migration visible, and preserves the existing check gate.
Tests use scripted or absent model traffic and disposable infrastructure.

## Files

- `apps/cli`: source and staged package access, installer, service adapters,
  upgrade, journal, health, database backup and recovery.
- `apps/runner` and `packages/runner-control`: drain, force and startup fencing.
- `apps/studio`, `apps/orchestrator`, `apps/studio-web`: candidate validation.
- `packages/release-schema`, `scripts/release-*`, `.github/workflows/release.yml`:
  builds, manifests, archives and publication.
- `scripts/db-prepare.ts`: spec 040 preparation through the compiled helper.
- Distribution, Build status and How we work: operator and verification instructions.
