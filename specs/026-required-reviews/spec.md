# Feature Specification: Required pull request reviews

**Feature Directory**: `specs/026-required-reviews`

**Created**: 2026-12-09

**Status**: Implemented

**Input**: Repositories decide which changes require review; the Orchestrator waits for required reviews without a deadline and merges after the repository's conditions are satisfied. Show the pull request and review wait on the artifact.

## Clarifications

### Session 2026-12-09

- Q: How is the timeout handled when required review and an indistinguishable blocker coexist? → A: Pause the timeout during required review or requested changes, then resume the remaining time after approval; do not add permissions.

## User Scenarios & Testing

### User Story 1 - Review a critical change (Priority: P1)

A company marks a change for human review through its repository rules. Its people see the pull request and the execution waiting, and the Orchestrator merges after the required approvals.

**Why this priority**: It preserves the company's review gate without requiring a person to perform the merge.

**Independent Test**: Exercise an execution against code host observations before and after review and verify the state, visible link and merge.

**Acceptance Scenarios**:

1. **Given** an open pull request awaiting required reviews, **When** the merge step observes it, **Then** the execution shows that it is waiting for review and does not time out solely for this wait, even after a day.
2. **Given** the required reviews are satisfied and all other merge conditions pass, **When** the Orchestrator observes the pull request, **Then** it merges without a person initiating the merge.
3. **Given** a Runner opens a pull request, **When** Studio receives the fact, **Then** the artifact shows its link without waiting for a later update or merge.

### User Story 2 - Preserve ordinary merge behavior (Priority: P2)

A company that does not require reviews keeps automatic merging and existing failure handling.

**Why this priority**: A review gate must not add a human step to every execution.

**Independent Test**: Exercise a merge without required reviews and one with another blocking condition.

**Acceptance Scenarios**:

1. **Given** no review requirement and all other conditions pass, **When** the merge step observes the pull request, **Then** it merges automatically.
2. **Given** a blocker other than required review, **When** the existing merge wait expires, **Then** the step follows its existing timeout behavior.

### Edge Cases

- An unreadable or unknown review state never counts as approval.
- A detected conflict, failed check or closed pull request retains its existing handling even during a review wait; plan approval is rechecked before merging.
- A new head or a dismissed or invalidated review is re-evaluated before merging.
- Several repositories retain their existing merge order and readiness checks.
- A PR author's own review cannot satisfy GitHub's required approval.

## Requirements

### Functional Requirements

- **FR-001**: The Orchestrator MUST recognize a repository's required-review wait separately from other merge blockers.
- **FR-002**: The timeout MUST pause while review is required or changes are requested, and resume with the remaining time when that review wait ends; other blockers retain their existing behavior.
- **FR-003**: The Orchestrator MUST merge only when required reviews and all other existing merge conditions are satisfied.
- **FR-004**: Studio MUST project the Runner's pull-request-ready fact to the artifact and expose the pull request link.
- **FR-005**: Studio MUST expose the execution's current required-review wait to its clients.
- **FR-006**: The Studio web app MUST display the link and the review wait on the artifact.
- **FR-007**: Secrets MUST NOT appear in facts, client responses, logs or test evidence.

### Key Entities

- **Pull request**: A code-host change associated with an artifact and service.
- **Execution**: The artifact's run, whose merge step can await required review.

## Out of Scope

- Changing repository protection rules or arranging an approving identity.
- Approving a pull request on behalf of a person.
- Deploying or modifying staging.
- The real protected-PR observation, deferred until the separately configured rule and GitHub App exist.

## Deployment Context

- Quatilo runs inside a company's environment; its authenticated people use Studio and its Orchestrator reaches the company's configured code host.

## Critical Invariants

- **CI-001**: A missing or unsatisfied required review never becomes a merge (FR-003).
- **CI-002**: A required-review wait alone never ends in merge timeout (FR-002).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Deterministic tests cover unapproved, approved, no-review and non-review-blocked pull requests, including waiting over one day.
- **SC-002**: A test observes the pull request link and review wait on the artifact before the merge.
- **SC-003**: Tests cover unreachable observations and review invalidation by a new head or dismissal without merging.

## Assumptions

- The company configures the code host's review policy and provides an eligible reviewer.
- Existing artifact visibility and execution authorization continue to apply.
