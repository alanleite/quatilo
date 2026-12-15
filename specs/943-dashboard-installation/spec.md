# Feature Specification: Dashboard installation view

**Feature Directory**: `specs/943-dashboard-installation`

**Created**: 2026-12-15

**Status**: Implemented; the pull request waits for the maintainer's review

**Input**: The dashboard polish request recorded in `specs/940-dashboard-navigation/spec.md`: follow the distribution (installed Quatilo version, applied migrations, upgrade history from the installation's upgrade journal when there is one, health of the services), and plugins and capabilities, which the database does not hold. The installed dashboard is started with `DASHBOARD_DATA=<data folder>` (spec 931).

## Clarifications

- Q: Where does the view read? → A: `DASHBOARD_DATA`, read only: `installation.json`, the `versions/` folders and their `.quatilo/release.json`, where `current` points inside `versions/`, `upgrade-journal.json`, `upgrade-history/*/journal.json`, `backup-*/database.dump` (size and time only), and from the workspace `installation.json` names, `plugins/plugins.yaml` and each declared package's `package.json`. Never `state.json` or the dashboard's password file. Without `DASHBOARD_DATA` the view says so and still shows the migrations.
- Q: What is the upgrade history? → A: What the folder keeps (docs/architecture/distribution.md): the journal of the last upgrade, the forced ones kept in `upgrade-history`, the staged versions with their release time and the backups upgrades took. The journal has no times; the view uses when each file last changed and says so.
- Q: Which migrations? → A: `quatilo.schema_history` from the database, through the Tables view's read.
- Q: Health? → A: What the CLI checks: each `healthUrls` answering 2xx and Studio's `/catalog` answering 401, by GET on loopback only, no redirect, 3 s timeout. The Orchestrator and the Runner have no address; their units are listed.
- Q: Plugins and capabilities? → A: The workspace's declared plugins with the installed package's version, and a problem when the package is missing or declares another capability or version. Whether a plugin answers shows in the Launches view.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Know what is installed and healthy (Priority: P1)

An operator opens Installation and sees the installed version and release time, whether the services answer as expected, the last upgrade's phase, the plugins, and the migrations the database applied.

**Independent Test**: The `InstallationFolder` contract on the fake and on the adapter over a real temporary folder with loopback servers.

### User Story 2 - Read the upgrade history (Priority: P2)

An operator sees, newest first, the upgrade in the journal and the forced ones with their phase and versions, the staged versions and the backups.

**Independent Test**: `upgradeHistoryOf` domain tests.

### Edge Cases

- A folder that is not an installation (no `installation.json`) says so and probes nothing.
- A health address that is not loopback HTTP is not probed.
- A journal left in `migrating` or `recovery-failed` shows as failing.
- The journal's fence token never leaves the server; every text is masked.

## Requirements *(mandatory)*

- **FR-001**: A new port, `InstallationFolder`, MUST read the files above without following links where the CLI does not, with a 1 MiB limit per file, and never open `state.json`.
- **FR-002**: Health MUST be probed only on loopback HTTP addresses with GET.
- **FR-003**: `/api/installation` MUST answer null without `DASHBOARD_DATA`.
- **FR-004**: The view MUST show version, health, migrations, upgrades and plugins as the clarifications say.

## Out of Scope *(mandatory)*

- Running any CLI command, upgrading, restarting or probing the Runner's control socket.
- Comparing the database's history with the migrations a version expects.

## Deployment Context *(mandatory)*

The installed dashboard service on loopback, run by the installation's user, which owns the data folder; or `bun run dashboard` without a data folder.

## Critical Invariants *(mandatory)*

- The dashboard never writes, to the database or to the data folder.
- Passwords and the fence token never leave the server.

## Success Criteria *(mandatory)*

- **SC-001**: The contract passes on the fake and on the adapter.
- **SC-002**: Domain and app tests cover loopback checks, history, masking and the missing folder.
- **SC-003**: Screenshots of the Installation view with a disposable data folder and without one, reviewed.
- **SC-004**: `bun run check` passes.
