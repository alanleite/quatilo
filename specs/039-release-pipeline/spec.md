# Feature Specification: Distribution and upgrade

**Feature Directory**: `specs/039-release-pipeline`

**Status**: Implemented

Publish versioned Quatilo packages after merges and let an operator install and
upgrade one machine without a source checkout. The design is in
[Distribution and upgrade](../../docs/architecture/distribution.md).

## Clarifications

- **2026-12-11:** Install fresh from binaries; there is no automatic adoption of a
  source tree, existing Compose installation or pre-V0 database. The first target
  is a new installation for a pilot company; existing source deployments can stay as they are.
- **2026-12-14:** Trust authenticated GitHub Releases while the repository is private.
  Keep independent signature verification disabled. The installer registers its
  own services and starts its own PostgreSQL. The upgrade stops its writers, backs
  up the database, applies spec 040 migrations, checks health, and returns to the
  previous application when its database history is compatible. A database is
  never erased or restored by Quatilo.

## User scenarios

1. **Install a complete release.** Given a merge, a complete release identifies
   the commit and date and contains executable bundles for both platforms. Given
   the trusted package and a fresh directory, the operator starts the application
   without Bun or a checkout and creates an account. Missing or tampered package
   contents must not be executed.
2. **Upgrade a running installation.** Given a complete, valid release, the
   operator uses one command. It validates the candidate's configuration, drains
   the Runner, stops and holds local services, dumps and migrates the database,
   and restarts on the candidate. Existing accounts and application data remain.
3. **Recover or force.** A failed migration must not start the candidate and
   restores the previous application when its database history is still valid.
   Startup or health failure also rolls back only when that history is still
   compatible. An explicit `--force` cancels local active attempts rather than
   waiting for them. Force never bypasses package, workspace or database checks.

## Requirements

- **FR-001:** Publish one complete version for each merge to protected `main`.
  Retrying may finish a matching draft; it never replaces published assets or
  changes the merge gate.
- **FR-002:** Include executable CLI, Studio, Orchestrator, Runner, Studio web,
  dashboard, schema preparation and SQL inputs for macOS arm64 and Linux x86-64.
- **FR-003:** Select the latest complete GitHub Release from the expected private
  repository using a token. Verify release identity, platform and asset and file
  digests before installation. Refuse unavailable or invalid evidence.
- **FR-004:** Start a new bundled installation with a private data directory,
  local supervisor definitions and its dedicated database. Preserve its workspace,
  credentials, ports and session image across updates.
- **FR-005:** Validate a candidate's actual workspace and configuration before
  stopping anything, using the candidate's loaders without a database connection.
- **FR-006:** Hold local writers stopped while dumping and preparing the database.
  Use spec 040's non-destructive and transactional database preparation. Abort on
  an unsuccessful backup or an unknown database; never restore a dump automatically.
- **FR-007:** Drain the local Runner without cancelling active work. Confirm it
  has stopped and prevent its supervisor from admitting new work during the switch.
- **FR-008:** With `--force`, cancel active work explicitly, record the reason and
  confirm stop without bypassing safety checks.
- **FR-009:** Start and check the candidate. On failure, restore the prior package
  only when the preceding application can use the resulting database history.
  Drain the candidate during rollback with a bounded wait unless forced.
- **FR-010:** Serialize upgrades and use a durable journal. Interruption or
  unconfirmed recovery must not be reported as success.
- **FR-011:** Prove the success and failure paths with synthetic releases, real
  disposable supervisor units and a disposable PostgreSQL. No live models enter
  the tests.

## Deployment Context

The operator controls one fresh, binary-managed Quatilo installation under
launchd or systemd user units. The installation's database is local and dedicated.
The first production installation built this way is a pilot company's. The source
checkouts and the existing Compose deployment are separate installations.

## Out of Scope

- Installing to or upgrading real services during implementation.
- Adopting a source or Compose deployment, coordinating external database writers,
  or modifying the check workflows or merge gate.
- Restoring database dumps, downgrading committed migrations, or activating an
  independent signature trust policy for the private repository.

## Critical invariants

- **CI-001:** Invalid release bytes or configuration never stop a service.
- **CI-002:** A failed or unknown database operation never starts a candidate or
  destroys data. A committed incompatible migration never starts the old binary.
- **CI-003:** Normal drain does not cancel active attempts; force is explicit.
- **CI-004:** Candidate health failure and failed recovery never report success.

## Success criteria

- Build complete packages for both platforms; reject malformed, incomplete and
  tampered fixtures without publishing from tests.
- Install a compiled package in a disposable installation, create an account,
  switch to a new package, preserve the account and apply an ordered migration.
- Break a candidate migration deliberately; confirm rollback to the previous
  package, readable dumps, preserved data and absence of partial migration state.
- Prove drain and force against a disposable queue and exercise an interruption
  without activating a candidate on an unknown database.
