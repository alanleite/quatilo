# Feature Specification: Pull request readiness without check-run access

**Feature Directory**: `specs/021-pr-merge-state`

**Created**: 2026-12-08

**Status**: Implemented; approved for planning and implementation by maintainer Alan on 2026-12-08

**Input**: The maintainer chose to read readiness from the pull request rather than check runs, keeping commit statuses and the existing merge behaviors.

## Clarifications

### Session 2026-12-08

- Q: What should happen when the pull request reports an unstable aggregate state without a failed commit status? → A: Wait until ready or timeout. Alan explicitly approved this and the rest of the mapping in `plan-proposal.md`, including its existing-behavior precedence, before implementation.

## User Scenarios & Testing

### User Story 1 - A least-access token can observe readiness (Priority: P1)

A harness engineer gives the Orchestrator a fine-grained GitHub token with Contents read/write, Pull requests read/write and Commit statuses read. The Orchestrator observes a pull request without check-run access and, when it is ready and the existing approval and other merge conditions hold, merges it.

**Why this priority**: the current check-run read is refused with that token.

**Independent Test**: a local code-host stand-in refuses check-run reads; the adapter does not request them and the merge decision can proceed from the pull request and commit statuses.

**Acceptance Scenarios**:

1. **Given** a ready pull request and passing commit statuses, **When** the Orchestrator observes it, **Then** it can proceed without reading check runs.
2. **Given** a failed commit status, **When** the Orchestrator observes it, **Then** it follows the existing failing-check path.
3. **Given** readiness not yet calculated, **When** the Orchestrator observes it, **Then** it waits rather than treating it as ready.
4. **Given** a branch behind its base or in conflict, **When** the Orchestrator observes it, **Then** it follows the existing update or conflict path respectively.

### Edge Cases

- A code-host request fails or returns an unexpected body: it is not treated as readiness.
- A status list is incomplete: retain the existing pending behavior.
- A draft, rules-blocked, or unrecognized readiness state is not treated as ready.
- An unstable aggregate state without a failed commit status waits until ready or timeout; a failed commit status follows the existing failure path.

## Requirements

### Functional Requirements

- **FR-001**: The Orchestrator MUST determine pull-request readiness from the pull request's own merge state without reading check runs.
- **FR-002**: The Orchestrator MUST retain its existing commit-status read and its handling of passed, failed, pending and incomplete status lists.
- **FR-003**: A calculated ready state, an uncalculated or blocked state, an out-of-date branch, and a conflict MUST lead respectively to the existing ready, wait, update and conflict paths, subject to other existing conditions.
- **FR-004**: Failed or unavailable observations, unknown states and missing calculated readiness MUST NOT count as ready.
- **FR-005**: The existing approval, multi-repository ordering, merge safety and retry behavior MUST remain unchanged.
- **FR-006**: An unstable aggregate state without a failed commit status MUST wait until ready or timeout.

### Key Entities

- **Pull request observation**: the code host's lifecycle, head, readiness, branch relationship and commit statuses for a pull request.

## Out of Scope

- Changing conflict handling to stop for an engineer.
- Reprocessing facts on initial startup or making merge an intermediate step.
- Changing `.env` filtering, authentication, or introducing a GitHub App.
- Changes to staging or the test repositories.

## Deployment Context

The Orchestrator runs in a company's environment and observes its configured GitHub repositories using the workspace token. GitHub's repository rules remain the enforcement point for required checks.

## Critical Invariants

- **CI-001**: Unknown or uncalculated readiness never permits merge (FR-004).
- **CI-002**: Existing approval and head-bound merge safety remain in force (FR-005).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Deterministic adapter and domain tests cover each readiness state, unavailable responses and commit status outcomes without check-run access.
- **SC-002**: An unknown readiness or refused approval produces no merge action.
- **SC-003**: The existing conflict, branch update and commit-status failure paths remain covered.

## Assumptions

- The company's GitHub branch protection enforces any required checks at merge time.
- The observed PR state is an aggregate; it need not identify an individual check or distinguish all reasons for a non-ready state.
