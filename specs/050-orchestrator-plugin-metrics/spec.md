# Feature Specification: Orchestrator metrics provider

**Feature Directory**: `specs/050-orchestrator-plugin-metrics`

**Created**: 2026-12-12

**Status**: Implemented; decisions delegated by the maintainer

**Input**: Metrics capability of the Orchestrator plugin goal.

## User Scenarios & Testing

### User Story 1 - Observe a named metric (Priority: P1)

A harness engineer can simulate a metric observation for a service and environment over a specified window, so the Orchestrator has an unambiguous signal to judge.

**Independent Test**: Request a configured observation from each of the three providers and compare its identity, value, source and observation time.

**Acceptance Scenarios**:

1. **Given** a configured observation available at the simulated time, **When** it is requested by stable metric name, service, environment and window, **Then** its finite value, source and observed time are returned with the same identity.
2. **Given** a different name, service, environment or window, **When** it is requested, **Then** no other observation is substituted.

### User Story 2 - Keep uncertainty safe (Priority: P1)

A harness engineer can rely on missing or uncertain signals never advancing a change.

**Independent Test**: Exercise the listed failures through the capability boundary and assert hold or refusal.

**Acceptance Scenarios**:

1. **Given** a provider error, timeout, missing, delayed, unknown, future or invalid signal, **When** the Orchestrator interprets it, **Then** it holds or refuses, never succeeds.
2. **Given** a missing configured package or incompatible version, **When** the Orchestrator starts, **Then** it refuses startup.

### User Story 3 - Compare implementations (Priority: P2)

A provider author can verify a disk simulation, a network-free external-service mock and an in-memory fake against the same metrics behavior.

**Independent Test**: Run the same capability suite and the foundation's generic conformance kit on all three implementations.

**Acceptance Scenarios**:

1. **Given** identical scenarios and simulated time, **When** the three providers are tested, **Then** all satisfy the same contract and uncertainty rules.

### Edge Cases

- An observation is not yet available, is older than the caller's allowed age, or has an observation time in the future.
- The provider responds with a mismatched identity or window, a non-finite value, invalid fields or an unknown result.
- A window has reversed or equal endpoints; such a request is refused, not silently corrected.

## Requirements

### Functional Requirements

- **FR-001**: The Orchestrator MUST read by stable metric name, service, environment and a nonempty time window; responses MUST preserve that identity and contain a finite value, source and observation time.
- **FR-002**: The disk simulation MUST use explicit scenarios and simulated time, and MUST NOT write its state to the read-only workspace.
- **FR-003**: A network-free service mock and an in-memory fake MUST pass the same metrics suite and generic plugin conformance kit as the disk provider.
- **FR-004**: Errors, timeouts, missing, delayed, unknown, future, mismatched or invalid signals MUST hold or refuse, never succeed. Missing values MUST NOT be substituted with zero.
- **FR-005**: Providers MUST observe only; rollout decisions remain in the pure Orchestrator domain.
- **FR-006**: The boundary MUST honor the foundation's declared-variable isolation and startup refusal for missing or incompatible packages.
- **FR-007**: Tests MUST be deterministic, use simulated time, and require no network, real vendor or token.

### Key Entities

- **Metric request**: Stable name, service, environment and window.
- **Observation**: Request identity, finite value, source and observation time.
- **Scenario**: Explicit observation and its simulated availability time.

## Out of Scope

- Real vendor integration, networking, credentials, and app-facing metric APIs.
- Release orchestration, persistence of observation and hold facts, and calling a person; these belong to the subsequent launch delivery.
- Aggregation, interpolation and implicit values.

## Deployment Context

The Orchestrator loads company-selected plugins in the company's environment through the foundation. The supplied implementations are simulations, not production analytics integrations.

## Critical Invariants

- **CI-001**: An uncertain or invalid observation cannot become success (FR-004).

## Success Criteria

### Measurable Outcomes

- **SC-001**: All three implementations pass one shared metrics suite and the foundation's generic conformance kit.
- **SC-002**: Each failure listed in FR-004 has a deterministic test asserting a hold or refusal; startup failure is verified for both missing and incompatible providers.
- **SC-003**: A test proves that breaking CI-001 makes its test fail, then restores the behavior.

## Assumptions

- Foundation PR #85 provides the versioned host, strict schemas, generic conformance kit and process isolation.
- The host evaluates freshness with its Clock after receiving a response and the caller's maximum acceptable age; a later launch delivery records facts and calls a person.
