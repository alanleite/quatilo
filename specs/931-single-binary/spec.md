# Feature Specification: One Quatilo binary

**Feature Directory**: `specs/931-single-binary`

**Created**: 2026-12-15

**Status**: Draft

## User scenarios and testing

### Install from a smaller download (P1)

As an operator, I download one compiled executable for my platform. I can
install the same independent services and see the dashboard locally without
installing a language runtime.

1. Given either supported platform, packaging produces one compiled executable
   with the existing CLI and the Studio, Studio web, Orchestrator, Runner,
   dashboard and database preparation commands.
2. Given a clean installation, the service manager starts each of the five
   services via the single executable. The dashboard answers on loopback.

### Upgrade an existing installation (P1)

As an operator, I run `quatilo upgrade` from my existing installation and can
still use my existing workspace, configuration, credentials and database after
the release format changes.

1. Given the previous seven-binary release installed in a disposable environment,
   upgrading to the single-binary bundle uses the installed CLI and leaves the
   existing Studio account, workspace, Runner and service health intact.
2. Given a candidate that fails database preparation, the service set and data
   remain recoverable under the existing upgrade rules.

## Requirements

- **FR-001**: Each release archive MUST contain one compiled `quatilo` executable,
  six shell compatibility launchers and the existing schema inputs, with no
  second language runtime. It MUST provide the existing operator commands
  plus `serve` and `db prepare`.
- **FR-002**: Fresh persistent installations MUST register Studio, Studio web,
  Orchestrator, Runner and dashboard as independent user services invoking
  `quatilo`. The read-only dashboard MUST bind to IPv4 loopback on its own port.
- **FR-003**: The installed seven-binary CLI MUST accept the candidate package.
  Existing installations retain their service definitions, including any
  separately operated dashboard, and the existing database backup, migration,
  restart and recovery rules. No data, workspace or credentials move.
- **FR-004**: The Linux publication gate MUST prove the actual installed CLI
  upgrades the preceding release and preserves sign-in and service health.
- **FR-005**: Record measured compressed archive and uncompressed tar sizes for
  both platforms before and after, with the build reference. Update Distribution,
  How we work and Status.

## Critical invariants

- **CI-001 (FR-003, FR-004)**: The packaged legacy upgrade MUST remain executable
  and preserve the database. The acceptance test MUST fail when a required
  backward-compatible entry point is missing or broken.
- **CI-002 (FR-002)**: An installed dashboard MUST stay on loopback. A
  service-definition or integration assertion MUST fail if its bind changes.

## Out of scope

New platforms, release signing or source policy, changes to `up` service
topology, retroactively creating a dashboard service in an existing installation,
rewriting existing user-managed units, changing database contents or roles,
and production operations.

## Deployment context

Private GitHub Releases and local/offline bundles, macOS arm64 with launchd and
Linux x86-64 with systemd user units, Docker PostgreSQL, and one Runner per
installation. The compatibility path covers existing private installations;
use only disposable installations for proof. See
[Distribution and upgrade](../../docs/architecture/distribution.md). Studio owns account and API
behavior, Runner its lifecycle, Orchestrator its existing server, and Studio web
and dashboard their own views. Packaging and installation are CLI tooling.

## Success criteria

- **SC-001**: The build and archive checks confirm a single compiled artifact in
  each bundle and the same commands work from source.
- **SC-002**: Focused integration verifies fresh installation and loopback
  dashboard on the native manager. The publication gate verifies a real upgrade
  on Linux x86-64 from the preceding package.
- **SC-003**: Four before/after byte pairs are reproducible using the same
  archive method and Bun version, comparing with the seven-binary base
  `f88886ad`. Both compressed and uncompressed sizes decrease on each platform.
