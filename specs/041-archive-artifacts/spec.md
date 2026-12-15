# Feature Specification: Archive artifacts safely

**Feature Directory**: `specs/041-archive-artifacts`

**Created**: 2026-12-12

**Status**: Implemented

**Input**: Correct the existing archive capability and the closed PR's defects: protect against races from all origins, correct the schema constraint if necessary with a tested post-V0 migration, and make the Studio web action recover.

## Clarifications

### Session 2026-12-12

- Q: What happens to requests or work already admitted for an artifact when it is archived while no Runner session is currently executing? → A: Archiving is refused with a clear message while work is admitted, queued or running. A flow waiting for a person may be archived. Once archived, no action changes it until it is unarchived.
- Q: Does a stopped execution waiting for a person count as admitted work? → A: Yes. It prevents archiving until it no longer holds the artifact.

### Session 2026-12-13

- Q: How do components coordinate archive and work admission? → A: The artifact's existing archive state is authoritative. Studio mutations and Orchestrator execution starts check it in the same transaction as the change. The Orchestrator may read it directly for this purpose. No new coordination event is introduced.

## User Scenarios & Testing

### User Story 1 - Archive and restore work (Priority: P1)

A signed-in person archives an artifact from Studio and brings it back without losing its history.

**Why this priority**: People need to remove work from the default list without destroying it.

**Independent Test**: Archive an eligible artifact, verify its absence from the default list and presence in the archived list, then restore it and compare its content and history.

**Acceptance Scenarios**:

1. **Given** an eligible artifact, **When** a person archives it, **Then** it leaves the default list and remains readable in the archived list.
2. **Given** an archived artifact, **When** a person restores it, **Then** it returns to the default list with its existing data intact.
3. **Given** a request to archive, **When** work or another request arrives concurrently from Studio, the Orchestrator or the Runner, **Then** the resulting state is consistent and no effect occurs after archiving.
4. **Given** an archive action completes or fails, **When** the person can act again, **Then** the relevant action is enabled and a failure is explained.
5. **Given** a flow run waiting for a person and no admitted, queued or running work, **When** a person archives its artifact, **Then** it is archived without losing the flow run.
6. **Given** admitted, queued or running work on an artifact, **When** a person asks to archive it, **Then** Studio refuses and explains why.
7. **Given** an archived artifact, **When** an action other than unarchiving would change it, **Then** the action changes nothing.
8. **Given** a stopped execution waiting for a person, **When** a person asks to archive its artifact, **Then** Studio refuses and explains that the execution holds it.

### User Story 2 - Upgrade existing data (Priority: P1)

An operator starts the new release against an empty database or a V0 database containing existing work.

**Why this priority**: The first post-V0 migration must preserve work and allow the new archive behavior.

**Independent Test**: Apply the schema to an empty PostgreSQL database and upgrade a V0 database through `quatilo up`; compare the pre-existing data hashes.

**Acceptance Scenarios**:

1. **Given** a V0 database with representative data, **When** `quatilo up` upgrades it, **Then** existing data is preserved and the updated archive operation succeeds.
2. **Given** an empty database, **When** the schema is prepared, **Then** the same archive operation succeeds.

### Edge Cases

- Concurrent archiving and a flow start, approval, execution or other request must not produce effects after archive.
- Work that has finished executing but whose result has not yet been applied must not lead to an effect after archive.
- A committed request awaiting asynchronous processing must not start work after archive.
- Archiving an already archived artifact and restoring an active artifact return a refusal.
- Failed or completed web actions do not leave their controls permanently busy.

## Requirements

### Functional Requirements

- **FR-001**: Studio MUST let a signed-in person archive an eligible artifact and restore it, retaining its existing content and history.
- **FR-002**: Studio, the Orchestrator and the Runner MUST ensure that an archive and any concurrent operation on its artifact leave a consistent final state without an effect after archiving.
- **FR-003**: Studio web MUST make the archive action available again after an error or completion and explain refusals.
- **FR-004**: The schema change MUST be applied by an ordered migration after V0 without deleting or changing existing data and MUST permit eligible artifacts to be archived.
- **FR-005**: Studio MUST allow archiving a flow waiting for a person, but refuse with a clear message when work on the artifact is admitted, queued or running.
- **FR-006**: Once archived, no action may change an artifact until it is unarchived.
- **FR-007**: The Studio API contract MUST describe `archived=false` consistently with the existing behavior and archive-specific contract.
- **FR-008**: Studio MUST refuse archiving while an execution is stopped and holds the artifact.

### Key Entities

- **Artifact**: A piece of work with its history and archive state.
- **Work**: Activity associated with an artifact, including flow runs, approvals, execution and Runner sessions.

## Out of Scope

- Deleting artifacts.
- Automatically archiving artifacts after inactivity.

## Deployment Context

- Studio and its web app serve authenticated company users; the Orchestrator and Runner coordinate work through the company's database.

## Critical Invariants

- **CI-001**: No concurrent operation causes an effect on an artifact after it is archived (FR-002).
- **CI-002**: Upgrading a V0 database preserves its existing data (FR-004).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Deterministic tests cover each archive race, including API, Orchestrator and Runner paths.
- **SC-002**: Real PostgreSQL tests pass on an empty database and on V0 data upgraded through `quatilo up`, with matching hashes for existing data.
- **SC-003**: A web interaction test proves the action recovers after success and failure.

## Assumptions

- Existing authentication and the existing archived view remain in use.
