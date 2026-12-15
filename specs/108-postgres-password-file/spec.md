# Feature Specification: PostgreSQL's superuser password in a private file

**Feature Directory**: `specs/108-postgres-password-file`

**Created**: 2026-12-15

**Status**: Implemented on a local branch for the release integration; tests run on the integrated branch

**Input**: Decision of the maintainer, relayed by the lead (translated from Portuguese): "Take the PostgreSQL administrator password off the command line before the repository opens. Today Quatilo starts the container with `-e POSTGRES_PASSWORD=<password>`, and the password shows in `ps` and in `docker inspect`. Result, following the official image's pattern: the password stays in a file of the installation with mode 0600; the file is mounted read only in the container; the container receives `POSTGRES_PASSWORD_FILE`; and Quatilo's services read the passwords from files, never from arguments. It applies to `quatilo install`, `quatilo up` and `quatilo upgrade`. On an existing installation, the upgrade creates the file with the current password and recreates the container without losing data, because the volume stays. Tests: the password does not show in `ps` or `docker inspect` after install and after upgrade; upgrading an old installation preserves data and login; rollback works. Docs: Distribution and Build status." Finding 1 of the pre-opening vulnerability study.

## Clarifications

- Q: Where does the file live? → A: `postgres-password` in the data folder, beside `state.json`, mode 0600, written without following links. `state.json` keeps the password too, because the preceding release reads it during a rollback.
- Q: How does the container read a file only its owner can read? → A: The official image's entrypoint reads `POSTGRES_PASSWORD_FILE` as root, exports the value, drops to the `postgres` user and clears every `POSTGRES_*` variable before PostgreSQL starts. Root in the container reads the 0600 file; the PostgreSQL process never holds the password in its environment.
- Q: The services' passwords? → A: Studio, the Runner, the Orchestrator and the dashboard already receive their database URLs in the environment set by their private (0600) service definitions or by the CLI, never as arguments. Changing them to read files would rewrite the service definitions on upgrade, which the upgrade preserves by design; that stays as it is. Only the superuser's password was on a command line.
- Q: Where does the upgrade recreate the container? → A: In the candidate's schema preparation (`db-prepare --coordinated --existing`), the only candidate code the preceding release runs after it stops the services and takes the dump; the dashboard's password file of spec 944 uses the same step.
- Q: Rotation of a password that was exposed? → A: Not in this feature; Build status says that installations that ran an earlier release keep it.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - No password on a command line or in the container's settings (Priority: P1)

An operator installs Quatilo, or starts it with `quatilo up`, on a machine with other local users: neither `ps` nor `docker inspect` shows the superuser's password.

**Acceptance Scenarios**:

1. **Given** `quatilo install` or `quatilo up`, **Then** the data folder holds `postgres-password` (0600) with the superuser's password, the container mounts it read only at `/run/secrets/postgres-password` and has `POSTGRES_PASSWORD_FILE` and no `POSTGRES_PASSWORD`, and no process argument contains the password.
2. **Given** a password file path a bind mount cannot name safely (relative, with a comma, a quote or a control character), **Then** nothing starts.

### User Story 2 - Upgrading an earlier installation (Priority: P1)

An operator upgrades an installation whose container has the password in its environment.

**Acceptance Scenarios**:

1. **Given** such an installation, **When** it upgrades, **Then** the file is written with the current password, the container is recreated from the same image on the same volume, data and logins are preserved, and the earlier container is removed.
2. **Given** the new container does not start, **Then** the earlier container returns under its name and the upgrade restores the previous version.
3. **Given** a later failed migration, **Then** the rollback restarts the previous version with the recreated container and logins work.

### Edge Cases

- A container that already reads the file is kept; a missing file is written again and a leftover earlier container is removed.
- An upgrade interrupted between renaming the earlier container and starting the new one leaves the installation's container missing; the upgrade then reports that operator recovery is required, and renaming `quatilo-up-<id>-legacy` back restores it.
- On macOS, a data folder that Docker's virtual machine does not share makes the mount fail and PostgreSQL does not start.

## Requirements *(mandatory)*

- **FR-001**: `quatilo install` and `quatilo up` MUST write the superuser's password to the private file and start PostgreSQL with `POSTGRES_PASSWORD_FILE` and the file mounted read only, with no argument carrying the password.
- **FR-002**: `quatilo upgrade` MUST move an installation whose container takes the password from its environment to the file, recreating the container from the same image on the same volume after the dump.
- **FR-003**: If the recreated container does not become ready, the step MUST restore the earlier container and fail the migration so the upgrade restores the previous version.
- **FR-004**: Distribution and Build status MUST describe the file and the upgrade step.

## Out of Scope *(mandatory)*

- Rotating a superuser password exposed by an earlier release.
- Changing how services receive their database URLs.
- The development database in `docker-compose.yml` and the disposable test clusters, whose passwords are fixed or generated per run.

## Deployment Context *(mandatory)*

Each installation's own PostgreSQL container on loopback, on Linux with the systemd user manager or macOS with launchd; Docker on the same host.

## Critical Invariants *(mandatory)*

- The upgrade never drops the database volume; the recreated container uses the same volume and image.
- No process argument and no container setting carries the superuser's password.

## Success Criteria *(mandatory)*

- **SC-001**: Fast tests prove FR-001's arguments and FR-002 and FR-003 on fakes.
- **SC-002**: The Docker contract shows that PostgreSQL reads the file and `docker inspect` and `ps` do not show the password.
- **SC-003**: The disposable bundle test checks `docker inspect` and `ps` after install, after upgrading a container made the earlier way, with data and login preserved, and after a rollback; the release upgrade proof checks them after upgrading from the preceding published release.
