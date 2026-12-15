# Feature Specification: Independent test suites

**Feature Directory**: `specs/980-test-suite-isolation`

**Created**: 2026-12-11

**Status**: Implemented

**Input**: Split the local merge gate from infrastructure-dependent integration tests, prepare disabled CI, and document the maintainer's 2026-12-11 authorization of the review models resolved by quatilo-review.

## User Scenarios & Testing

### User Story 1 - Run the gate without infrastructure (Priority: P1)

A maintainer or agent runs the merge gate without Docker, PostgreSQL, network access or paid models, including in a Runner session without Docker.

**Why this priority**: Every agent must be able to validate before merge.

**Independent Test**: Run the gate with Docker unavailable and confirm all independent checks pass.

**Acceptance Scenarios**:

1. **Given** no external services, **When** the maintainer runs the local gate, **Then** it completes successfully within its documented budget.
2. **Given** a test that reaches infrastructure, **When** it is classified independent, **Then** a deterministic check rejects it.

### User Story 2 - Preserve integration coverage (Priority: P1)

A maintainer runs the infrastructure-dependent suite separately and can enable CI later to run both suites on pull requests.

**Why this priority**: Tests of real adapters and SQL must not disappear.

**Independent Test**: Run the integration suite once with its prerequisites and count its tests.

**Acceptance Scenarios**:

1. **Given** integration prerequisites, **When** the maintainer runs the integration command, **Then** all classified integration tests execute and report their count and duration.
2. **Given** disabled CI, **When** a pull request is opened, **Then** this change does not enable GitHub Actions.
3. **Given** CI later enabled, **When** a pull request is opened, **Then** both suites run.

### Edge Cases

- Every discovered test file belongs to one suite, including newly added files.
- A missing integration prerequisite fails the integration command rather than silently skipping coverage.
- While CI is disabled, infrastructure failures can reach main without being tested.

## Requirements

### Functional Requirements

- **FR-001**: The entire local merge gate MUST run with no external service, PostgreSQL, Docker, network including loopback, or paid model.
- **FR-002**: Every test file MUST belong deterministically to exactly one suite; a guard MUST reject direct infrastructure imports and network calls in synthetic tests and their relative helpers.
- **FR-003**: The integration suite MUST run independently of the local gate and retain the existing integration coverage.
- **FR-004**: The repository MUST provide CI for both suites on pull requests, without enabling CI or changing GitHub settings.
- **FR-005**: Each suite MUST have a documented time budget and report test counts and duration; prove the synthetic gate without Docker and run the integration suite once as evidence.
- **FR-006**: Documentation MUST state the current merge gate, the steps to re-enable CI, and the risk that integration runs nowhere by default while CI is disabled.
- **FR-007**: The maintainer-authorized models resolved by quatilo-review MUST be documented in the review skill and agent guidance.

## Out of Scope

- Enabling GitHub Actions or changing repository protection.
- Calling real model providers or changing product behavior.

## Deployment Context

- The local gate runs on a developer machine or in a Runner session without Docker or network; CI is disabled until the maintainer enables it.

## Critical Invariants

- **CI-001**: Direct infrastructure imports or network calls in synthetic tests are rejected by the guard (FR-001, FR-002).
- **CI-002**: Integration tests are not silently lost when the suites are separated (FR-002, FR-003).

## Success Criteria

### Measurable Outcomes

- **SC-001**: The local gate passes without Docker, with a measured duration and a documented budget.
- **SC-002**: Both suites report counts and the integration suite passes once with prerequisites.
- **SC-003**: Planted direct infrastructure imports and network calls fail the guard.
- **SC-004**: The disabled CI configuration schedules both suites for pull requests once enabled.

## Assumptions

- Existing synthetic model responses remain useful in integration tests but do not make those tests infrastructure-free.
- The maintainer approves the rule summary before the pull request opens.
