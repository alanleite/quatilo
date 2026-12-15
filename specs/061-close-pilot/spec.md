# Feature Specification: Resolve a stopped execution

**Feature Directory**: `specs/061-close-pilot`

**Created**: 2026-12-14

**Status**: Implemented

**Input**: Show stopped executions and let an authorized person record that
the underlying partial or unknown merge has been manually resolved.

## Clarifications

### Session 2026-12-14

- Q: How is a stopped execution released? → A: A person holding a restart role
  reconciles the situation manually and records a non-empty note. Quatilo does
  not retry the merge or claim what happened on the code host.
- Q: Does this work include the Pilot proof, mockup or release plan? → A: No;
  those are separate work.

## User Scenarios & Testing

### User Story 1 - Find a stopped execution (Priority: P1)

A person can find an artifact whose execution is stopped after a partial merge
or an unknown result, and see the reason without relying on a notification.

**Independent Test**: Produce each stop condition and read the artifact page,
the filtered `/v1` list and Home.

**Acceptance Scenarios**:

1. **Given** a partial or unknown merge, **When** the execution stops, **Then**
   the artifact page displays a pending state and the reason.
2. **Given** stopped and non-stopped artifacts, **When** a person selects the
   stopped-execution filter on Home or the API, **Then** the results contain
   stopped artifacts only.
3. **Given** a release acknowledged by the Orchestrator, **When** the filtered
   list is read again, **Then** that execution no longer makes its artifact
   pending. A requested but unacknowledged resolution remains pending.

### User Story 2 - Record resolution (Priority: P1)

An authorized person fixes the situation outside Quatilo and records a note;
the artifact can then be archived or run again from scratch.

**Independent Test**: Resolve a stopped run as an authorized person, inspect
the resolution fact and exercise archiving and restart on separate artifacts.

**Acceptance Scenarios**:

1. **Given** a stopped run and a person with a restart role, **When** they
   record a non-empty note, **Then** Studio records a person-authored resolution
   fact and the Orchestrator releases the artifact.
2. **Given** an unauthorized person, an empty note, or a run that is not
   stopped, **When** resolution is requested, **Then** nothing is recorded.
3. **Given** concurrent or repeated resolution requests, **When** they race,
   **Then** at most one resolution is recorded for that stopped run.
4. **Given** a resolved run, **When** a person archives or requests a new run,
   **Then** the existing authorization and admission rules still apply, and
   the earlier history remains available.

### Edge Cases

- A delayed projection must not permit duplicate resolution or release the
  wrong run.
- A stopped run remains held until the Orchestrator processes its resolution.
- A missing execution configuration or unreadable roles refuses resolution.
- An unknown merge result is never retried blindly.
- An unknown, mismatched, non-stopped or replayed run releases nothing.

## Requirements

### Functional Requirements

- **FR-001**: Studio MUST expose the stop's recorded reason and status on the
  artifact, an execution-stopped filter in `/v1`, and a filter on Home. The
  filter intersects the existing filters and includes a stopped run until the
  Orchestrator records its release.
- **FR-002**: Studio MUST accept a resolution only from a person holding a
  restart role of the execution, with a note non-blank after trimming and at
  most 10,000 characters.
- **FR-003**: Studio MUST record one resolution fact with the person, note,
  artifact and execution run; duplicate and stale requests MUST be refused.
- **FR-004**: The Orchestrator MUST process the fact and release only its
  matching stopped run, after checking run, artifact and execution identity and
  the recorded roles against the workspace's current restart roles, without
  retrying or asserting a merge outcome. It records a rejection when the
  request cannot be applied; a later authorized request may then be made.
- **FR-005**: A resolved run MUST remain in history and no longer hold its
  artifact, subject to other active work and existing archive/restart rules.
- **FR-006**: Documentation MUST describe this recorded manual resolution
  instead of claiming that the Orchestrator calls a person.

### Key Entities

- **Stopped execution**: an execution held after a partial or unknown merge,
  with its reason.
- **Resolution**: an authorized person's note, recorded as an immutable fact.

## Out of Scope

- Pilot-wide end-to-end proof and changes to `docs/status/releases.md`.
- Continuing from a branch, cancelling an active run, or changing GitHub.
- The HTML mockup component.

## Deployment Context

- Studio, Orchestrator and their PostgreSQL database run in a company's
  installation. Authenticated company members use the API and web app.

## Critical Invariants

- **CI-001**: Only one authorized person-authored resolution can release its
  matching stopped run; stale or concurrent requests cannot release another
  run (FR-002, FR-003, FR-004).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Both stop causes appear with their reason on the artifact and in
  the filtered API and Home.
- **SC-002**: Authorized resolution produces one fact, frees its artifact and
  preserves history; unauthorized, stale and duplicate requests change nothing.
- **SC-003**: Automated tests cover both stop causes, role and note validation,
  concurrency, restart, archiving and delayed fact processing.

## Assumptions

- Studio uses the execution's current workspace restart roles, consistent
  with its existing run-again authorization.
- A resolution note records the person's statement, not verified GitHub state.
