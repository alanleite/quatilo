# Feature Specification: Preserve installation databases

**Feature Directory**: `specs/040-preserve-database`

**Created**: 2026-12-11

**Status**: Implemented

**Input**: The maintainer requires that Quatilo never deletes, recreates or empties an installation database. An empty database starts at V0; unknown databases stop unchanged.

## Clarifications

### Session 2026-12-11

- Q: How are databases created before V0 adopted? → A: They are not adopted; an unknown database stops unchanged. The operator recreates pre-V0 installations separately after merge.
- Q: What happens when Quatilo roles already exist in the PostgreSQL cluster? → A: Refuse without changing roles or data; the operator provisions a new PostgreSQL cluster and volume outside Quatilo.
- Q: Can tests use a database supplied by `TEST_DATABASE_URL`? → A: No; integration tests use only disposable PostgreSQL controlled by the test harness.
- Q: How does upgrade prepare the database? → A: It uses the same preparation as `up`, after local services stop and before the candidate starts; a failed migration stops it, and rollback requires compatibility with the resulting database.
- Q: How are shared databases protected during migration? → A: A pending migration stops when safe coordination with other services cannot be established; no distributed coordination system is added now.
- Q: How does `up` establish coordination? → A: Its own PostgreSQL is prepared before its services start; it declares coordination automatically. For a separately managed shared database, the operator explicitly declares coordination after ensuring every other service is safe.

## User Scenarios & Testing

### User Story 1 - Start without losing work (Priority: P1)

An operator starts an installation repeatedly without losing its accumulated data.

**Independent Test**: Initialize an empty disposable database, add representative data, start again and compare the data hashes.

**Acceptance Scenarios**:

1. **Given** an empty database, **When** `quatilo up` prepares it, **Then** it creates the V0 schema and records V0.
2. **Given** a V0 database with data, **When** `quatilo up` runs again, **Then** its data hashes remain identical.
3. **Given** a database with an unknown state, including a pre-V0 schema, **When** `quatilo up` prepares it, **Then** it stops with a clear error before changing the database.

### User Story 2 - Apply later schema changes (Priority: P1)

When a later version changes the database schema, ordered migrations preserve existing data.

**Independent Test**: Exercise representative ordered migrations against disposable databases and observe success, failure and concurrency.

**Acceptance Scenarios**:

1. **Given** known pending migrations, **When** schema preparation runs, **Then** it applies them in order and records each completed migration.
2. **Given** a migration fails, **When** preparation stops, **Then** it does not record a partial migration as successful and the candidate services do not start.
3. **Given** an unknown version or changed migration history, **When** preparation runs, **Then** it stops without changing application data.

### User Story 3 - Keep tests separate from installations (Priority: P1)

Engineers run PostgreSQL integration tests without exposing an installation to test cleanup.

**Independent Test**: Run the integration suite and verify that every test database is created and removed by the harness and arbitrary database URLs are not accepted.

**Acceptance Scenarios**:

1. **Given** a test run, **When** integration tests run, **Then** they use disposable databases created for that run.
2. **Given** `TEST_DATABASE_URL` is set, **When** the suite runs, **Then** it does not use that database.
3. **Given** product code and SQL, **When** the deterministic safety check runs, **Then** destructive schema or database drops and table truncations on installation paths are rejected.

### Edge Cases

- Two starts prepare the same database concurrently.
- Schema initialization or a migration fails midway or is interrupted.
- A registered history is unknown, missing, reordered or altered.
- A local service uses a shared database while other machines still use it.
- Upgrade or recovery is interrupted after a migration commits.

## Requirements

### Functional Requirements

- **FR-001**: `quatilo up` MUST prepare an empty database with the current main schema as V0 and record its version before starting services.
- **FR-002**: Repeated starts MUST preserve all existing installation data.
- **FR-003**: An unknown database, including any pre-V0 database, MUST stop with a clear message before changing its contents or database roles.
- **FR-004**: No Quatilo command or production code path MUST drop, recreate or empty an installation database or schema. Remove `bun run db:recreate`.
- **FR-005**: Schema preparation MUST apply future ordered migrations once, transactionally with their record, checking migration history and preventing concurrent duplicate application.
- **FR-006**: The baseline is the current main schema; this delivery ships no schema-change migration.
- **FR-007**: Integration tests MUST use only test-run-owned disposable PostgreSQL; remove `TEST_DATABASE_URL` support.
- **FR-008**: A deterministic check MUST reject product paths that execute `DROP SCHEMA`, `DROP DATABASE` or `TRUNCATE` against installation databases.
- **FR-009**: The future `quatilo upgrade` MUST use the same preparation before starting the candidate; it MUST NOT automatically roll back code when compatibility with a committed migration is unknown.
- **FR-010**: Preparation through `up` or a future upgrade MUST stop before pending migrations when safe coordination of other services is not established.
- **FR-011**: The documentation MUST reflect the approved database and upgrade design, the actual implementation status, and the absence of pre-V0 adoption.

### Key Entities

- **Baseline V0**: The schema from the current main, applied once to an empty database.
- **Migration history**: The ordered, verified record of schema changes already applied to a database.

## Out of Scope

- Adopting, inspecting or migrating legacy installation databases.
- Backing up, restoring or operating staging, Prod, a pilot company's installation or any other real installation.
- Shipping an actual schema-change migration in this delivery.
- Implementing the unmerged release and upgrade feature of spec 039.
- Distributed coordination of shared database users.

## Deployment Context

- Quatilo runs on installations managed by an operator. PostgreSQL can be shared across machines; the operator controls its access. Integration tests use disposable local containers and synthetic model responses.

## Critical Invariants

- **CI-001**: No product path destroys an installation database or schema (FR-004, FR-008).
- **CI-002**: Unknown databases remain unchanged, including database roles (FR-003).
- **CI-003**: Baseline and migration records are atomic with the changes they describe (FR-001, FR-005).
- **CI-004**: Tests cannot target a supplied installation database (FR-007).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Empty database initializes at V0; a repeated `up` preserves a hash of its data.
- **SC-002**: An unknown database and its roles are unchanged after a refused start.
- **SC-003**: Ordered migration, failure and concurrent preparation cases pass against disposable PostgreSQL.
- **SC-004**: A deterministic safety check catches planted destructive statements on product paths.
- **SC-005**: `bun run check` and `bun run test:integration` pass without real model calls.

## Assumptions

- The operator separately provisions new PostgreSQL clusters and volumes for pre-V0 installations after the feature merges; this work never touches real installations.
- Spec 039 has not merged; its upgrade implementation must incorporate FR-009 and FR-010 before its own delivery.
