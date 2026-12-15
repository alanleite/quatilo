# Feature Specification: Studio rounds read service code

**Feature Directory**: `specs/032-studio-code-read`
**Created**: 2026-12-09
**Status**: Implemented
**Input**: Give each Studio flow step optional read-only access to workspace service code.

## User Scenarios & Testing

### User Story 1 - Ground a round in code (Priority: P1)

A harness engineer gives a step access to service code so its AI writes a plan informed by the implementation.

**Why this priority**: Planning without the code can miss the actual design.

**Independent Test**: Configure a step and inspect its dispatched request and prepared session.

**Acceptance Scenarios**:

1. **Given** a step requests all services, **when** a round starts, **then** it sees each service's current base-branch files and their paths.
2. **Given** a step names services, **when** a round starts, **then** it sees only those services.
3. **Given** a step does not request code, **when** its round starts, **then** it sees no service repositories.
4. **Given** a repository cannot be prepared, **when** its round starts, **then** the session does not start and the failure is reported.

### Edge Cases

- Missing, invalid, duplicate or unknown service names are refused rather than broadened.
- A request for all services is refused when the workspace declares none.
- A missing base branch or inaccessible remote fails preparation.
- The existing writable execution code path remains unchanged.

## Requirements

### Functional Requirements

- **FR-001**: A flow step MUST optionally request read-only access to all declared services or a named subset; absence grants none.
- **FR-002**: Studio MUST convey the step's access in every round request, including revisions and retries.
- **FR-003**: Runner MUST prepare the selected repositories from their current configured base branches and provide their service names and paths to the session.
- **FR-004**: Runner MUST mount those repositories read-only and MUST NOT give a session Git metadata or Git credentials.
- **FR-005**: Runner MUST NOT commit, push, create a branch or open a pull request for a Studio round.
- **FR-006**: Invalid access requests or services MUST be refused; preparation failures MUST stop before the session starts.
- **FR-007**: Existing Studio rounds and execution code sessions MUST retain their behavior.

### Key Entities

- **Step access**: optional selection of all services or a named subset.
- **Prepared repository**: a service's base-branch files and their session path.

## Out of Scope

- Writing service code from Studio rounds or publishing their changes.
- New heavy integration tests.

## Deployment Context

Quatilo runs on company-controlled infrastructure. Workspace maintainers configure services and flows; Runner sessions execute isolated agent workloads, with code-host credentials kept by the Runner.

## Critical Invariants

- **CI-001**: Studio rounds cannot write mounted service repositories or cause Git publication (FR-004, FR-005).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Tests demonstrate all-service, selected-service and no-access rounds, including revisions.
- **SC-002**: Tests demonstrate read-only mounts, no publication, invalid selection and preparation failure.
- **SC-003**: Existing execution code and round tests continue to pass.

## Assumptions

- A request resolves the base branch when the Runner prepares that attempt; repositories are not a cross-service atomic snapshot.
- An empty explicit service list is invalid; `read: true` without `services` means all services, while an absent code declaration grants none.
