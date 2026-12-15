# Feature Specification: Fact Log Reads

**Feature Directory**: `specs/043-fact-log-reads`

**Created**: 2026-12-12

**Status**: Implemented

**Input**: Keep fact-log table access inside its package, and validate and convert facts read by the Orchestrator.

## Clarifications

### Session 2026-12-12

- Q: What happens to the reader, its position and the report when a known-version fact fails its contract? → A: Alan approved option A: stop and report without advancing past the fact or committing its effects.

## User Scenarios & Testing

### User Story 1 - Safe fact reads (Priority: P1)

An operator needs the Orchestrator to use only facts that meet their contracts, so that unrecognized or invalid records cannot silently cause work.

**Why this priority**: Facts drive autonomous work and approvals.

**Independent Test**: Feed valid, invalid and unknown-version facts to the Orchestrator and observe its behavior.

**Acceptance Scenarios**:

1. **Given** valid known facts, **When** the Orchestrator reads them, **Then** their results match the prior behavior.
2. **Given** an unknown event type or version, **When** the Orchestrator reads it, **Then** it stops and reports it.
3. **Given** an invalid fact, **When** the Orchestrator reads it, **Then** it stops and reports it without advancing past it or committing its effects; a restart encounters it again while it remains invalid.

### User Story 2 - One boundary for facts (Priority: P1)

A maintainer needs all production components to read the fact log through its package, so its storage can change without bypassing its rules.

**Why this priority**: Direct access weakens the existing package boundary.

**Independent Test**: Run a deterministic boundary check against both permitted and prohibited accesses.

**Acceptance Scenarios**:

1. **Given** Studio and Orchestrator read valid facts, **When** their reads use the fact-log package, **Then** their results match those before the change.
2. **Given** a component outside the package accesses a fact-log table, **When** the boundary check runs, **Then** it fails; the documented dashboard exception remains.

### Edge Cases

- Unknown event types and versions stop and report, as Communication specifies.
- Invalid known-version payloads stop and report without advancing past the fact or committing its effects.
- Older supported versions are converted by the contract to the current form.

## Requirements

### Functional Requirements

- **FR-001**: Studio and Orchestrator MUST use the fact-log package for their fact-log table queries.
- **FR-002**: A deterministic check MUST reject external access to fact-log tables, except the documented dashboard exception, and a test MUST demonstrate the rejection.
- **FR-003**: The Orchestrator's sequential reader and its artifact-history read MUST validate and convert facts using their contracts before use.
- **FR-004**: An unknown event type or version MUST stop the reader and be reported without advancing the reader's position or committing effects.
- **FR-005**: An invalid fact MUST stop the reader and be reported by identity and refusal, without logging its payload or committing effects. The position remains before the fact being handled; the report identifies the invalid historical fact when that is different. Restarting encounters the invalid fact again while it remains invalid.
- **FR-006**: For valid facts, Studio and Orchestrator MUST retain their existing observable read results.

### Key Entities

- **Fact**: An immutable event with an envelope, type, version and payload.
- **Reader position**: The last handled fact, stored with the reader's effects.

## Out of Scope

- Removing the documented dashboard exception.
- Database preparation or destructive changes belonging to PR #80.

## Deployment Context

- Studio and Orchestrator run in the company's installation and communicate through the fact log; tests use synthetic data.

## Critical Invariants

- **CI-001**: A fact that fails its contract never drives Orchestrator work (FR-003, FR-005).
- **CI-002**: Components do not bypass fact-log table ownership (FR-001, FR-002).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Boundary tests prove that prohibited fact-log table access fails the check and the allowed exception passes.
- **SC-002**: Existing tests and a comparison of valid fact results pass for both readers.
- **SC-003**: Tests demonstrate invalid and unknown-version fact handling.
- **SC-004**: The full check and integration suite pass using synthetic data.

## Assumptions

- The maintainer approved option A and its architecture wording.
- The work starts from origin/main and syncs after PR #80 merges.
