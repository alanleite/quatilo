# Feature Specification: Synthetic test harness

**Feature Directory**: `specs/035-synthetic-tests`

**Created**: 2026-12-09

**Status**: Implemented

**Input**: The maintainer requires synthetic tests only in the merge gate, without weakening evidence of Quatilo behavior or executing paid model tests during this work.

## User Scenarios & Testing

### User Story 1 - Run the merge gate without model tokens (Priority: P1)

A Quatilo contributor runs the full check without provider credentials, paid requests or model-dependent outcomes, and receives deterministic evidence of Studio, Orchestrator and Runner behavior.

**Why this priority**: Model quotas, costs and variable responses must not block a pull request.

**Independent Test**: Run the full check without provider credentials and verify the recorded result, runtime and synthetic session evidence.

**Acceptance Scenarios**:

1. **Given** Docker and the test prerequisites but no provider credentials, **When** the full check runs, **Then** it runs the existing behavior coverage with scripted AI responses, makes no real model or paid provider requests, and reports its runtime.
2. **Given** a scripted failure or invalid response, **When** the relevant scenario runs, **Then** the same Quatilo failure handling is exercised and asserted.

### User Story 2 - Preserve isolation evidence (Priority: P1)

A contributor tests the Runner's effective isolation with real containers while the AI session is scripted.

**Why this priority**: A fake container cannot establish actual access restrictions.

**Independent Test**: Run container integration tests and observe effective credentials, mounts, Git boundary and resource limits.

**Acceptance Scenarios**:

1. **Given** a session in a real container, **When** isolation scenarios execute, **Then** they prove the existing credential, read-only code, Git outside the container and resource-limit guarantees with observable results.
2. **Given** disposable test databases, **When** the full check runs, **Then** PostgreSQL integration coverage continues to use real disposable containers.

### Edge Cases

- Missing required container infrastructure fails the affected check rather than silently skipping its evidence.
- An unexpected scripted interaction fails the scenario rather than silently manufacturing a success.
- Real-model verification is not part of the gate; if retained, it runs only by explicit request.

## Requirements

### Functional Requirements

- **FR-001**: The full merge gate MUST execute without real models, paid provider calls or provider credentials.
- **FR-002**: Scripted sessions MUST preserve the existing meaningful assertions of Studio, Orchestrator and Runner, including failure paths, rather than replacing Quatilo logic with a simulated outcome.
- **FR-003**: Container-dependent Runner evidence MUST use real containers and verify effective isolation, credential access, read-only code, Git outside the container and resource limits.
- **FR-004**: PostgreSQL integration tests MUST continue to use disposable real PostgreSQL containers by default.
- **FR-005**: The paid-request ledger and ceiling MUST no longer be part of the merge gate.
- **FR-006**: If real-model tests are retained, they MUST require an explicit separate invocation and MUST NOT run during this feature's development or verification.
- **FR-007**: The change MUST identify any existing test that cannot retain its meaning without a real model and explain why before deleting it.
- **FR-008**: The check MUST report its full runtime and remain within the existing check budgets without weakening tests.
- **FR-009**: Documentation and agent instructions made outdated by this change MUST be updated, including status and workspace-specific instructions.

## Out of Scope

- Changing product behavior or making a real-model test part of the merge gate.
- Testing real provider availability or the quality of generated content in synthetic sessions.

## Deployment Context

- Contributors and automation run the gate in a development environment with Docker and disposable test infrastructure; production sessions retain their existing configuration and behavior.

## Critical Invariants

- **CI-001**: The merge gate cannot reach a real model or paid provider, even when provider credentials exist in the environment (FR-001).
- **CI-002**: A passing isolation test cannot be obtained from simulated container access instead of observed effective access (FR-003).

## Success Criteria

### Measurable Outcomes

- **SC-001**: One full check passes with zero real model or paid provider calls and no provider credentials, and its elapsed time is reported.
- **SC-002**: Existing meaningful component and failure-path assertions remain covered, with a documented mapping of any changed scenarios.
- **SC-003**: Real-container isolation and disposable PostgreSQL tests pass, and missing prerequisites fail rather than skip.
- **SC-004**: Tests for each critical invariant fail when the corresponding guarantee is deliberately broken and pass once restored.

## Assumptions

- Docker and Git remain available to contributors running the full check.
- Synthetic session evidence establishes Quatilo behavior and effective isolation, not the behavior or quality of an external model.
