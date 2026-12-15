# Feature Specification: Runner external providers

**Feature Directory**: `specs/031-runner-external-provider`

**Created**: 2026-12-09

**Status**: Implemented

**Input**: Connect external integrations needed by a round's primary or fallback model before using it.

## Clarifications

### Session 2026-12-09

- The maintainer accepted the spec with no open questions.

## User Scenarios & Testing

### User Story 1 - Run with an external provider (Priority: P1)

A company can use an external integration for its round without configuring it by hand for each fresh session.

**Why this priority**: Each run starts with a new session server and its own state.

**Independent Test**: Simulate a delayed integration and model listing, then observe that the instructions are sent only after the model appears.

**Acceptance Scenarios**:

1. **Given** a round whose primary model needs an external integration, **When** the model becomes available, **Then** the Runner connects the integration before sending the instructions.
2. **Given** a fallback model that needs an external integration, **When** a provider failure triggers the fallback, **Then** the Runner connects it and waits for that model before resuming the session.
3. **Given** an integration that cannot be connected or a requested model that never appears, **When** the bounded wait ends, **Then** the run fails with a diagnostic and does not send work to that model.
4. **Given** a model on OpenCode Go or OpenRouter, **When** the round runs, **Then** its existing behavior is unchanged.

### Edge Cases

- The integration or model may appear after the server is otherwise ready.
- A cancel or timeout during preparation must not start the model call.
- A connection may succeed without a usable credential; a successful connection alone does not establish that a model call succeeds.
- Preparation uses the remaining run timeout. A later provider failure follows the existing fallback rule.

## Requirements

### Functional Requirements

- **FR-001**: The Runner MUST connect an external integration needed by the request's primary or fallback model and wait for that exact model before using it.
- **FR-002**: The wait MUST be bounded by the run's timeout and report a diagnostic when the integration cannot connect or the model does not appear.
- **FR-003**: Cancellation or timeout during preparation MUST prevent subsequent instructions or fallback resumption.
- **FR-004**: Models that do not use an external integration MUST retain their existing behavior.
- **FR-005**: Credentials MUST remain in the Runner's mounted credential folder, not in the image, request, workspace, result or events.

## Out of Scope

- Connecting models used only by subagents.
- Building or deploying a session image, or changing staging or production.
- New integration tests or model calls for this feature.

## Deployment Context

- The Runner communicates with an OpenCode server inside each isolated session container on the company's infrastructure. Credentials are supplied by the installation.

## Critical Invariants

- **CI-001**: Cancellation or timeout during preparation must not start a model call (FR-003).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Deterministic tests cover delayed readiness and the primary and fallback paths.
- **SC-002**: Deterministic tests cover connection refusal, a model that never appears, cancellation and timeout without sending work to the unavailable model.
- **SC-003**: Deterministic tests confirm unchanged behavior for models that do not need an external integration.

## Assumptions

- The session image supplies the integration and reads its credentials from the Runner's read-only mounted credential folder.
- A listed model does not prove that the provider will accept its credential.
