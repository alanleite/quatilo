# Feature Specification: Orchestrator alerts provider

**Feature Directory**: `specs/048-orchestrator-plugin-alerts`

**Created**: 2026-12-12

**Status**: Implemented; decisions delegated for proposal

**Input**: Alerts capability of the Orchestrator plugin goal.

## Clarifications

### Session 2026-12-12

- Q: How are uncertain sends handled? → A: Observe the same alert and operation identifiers before considering any retry; unknown is never confirmation.
- Q: What happens when an operation identifier is reused with different content? → A: Refuse it or hold safely without sending another alert.
- Q: Do simulated sends notify a person? → A: No. They model delivery only; the later launch capability records the hold and calls a person.

## User Scenarios & Testing

### User Story 1 - Simulate and observe an alert (Priority: P1)

A harness engineer verifies that an alert is sent and its result can be observed without contacting a real service.

**Independent Test**: Send an alert, observe it by the same identifiers, restart the disk-backed provider, and observe it again.

**Acceptance Scenarios**:

1. **Given** a new alert and operation, **When** it is sent and observed, **Then** the matching observation reports a sent state.
2. **Given** an already sent operation, **When** the identical request is repeated, **Then** no duplicate effect occurs; different content using the same operation is refused or held without another effect.

### User Story 2 - Keep uncertain alerts safe (Priority: P1)

A harness engineer can distinguish confirmed delivery from an uncertain or invalid response.

**Independent Test**: Exercise error, timeout, missing, late, unknown and invalid responses through the host.

**Acceptance Scenarios**:

1. **Given** an uncertain send, **When** it is reconciled, **Then** only a matching fresh sent observation confirms it; an unknown or unavailable observation holds.
2. **Given** any error, timeout, absent, stale, unknown or invalid signal, **When** interpreted, **Then** it holds or refuses and never permits progress.

### User Story 3 - Compare providers (Priority: P2)

A provider author verifies the same observable contract on the disk simulator, local external-service mock and memory fake.

**Independent Test**: Run one shared alert behavior suite and the foundation conformance kit on all three.

**Acceptance Scenarios**:

1. **Given** any of the three providers, **When** its shared suite runs, **Then** identity, send, observation, conflicts and unknown results obey the same contract.

### Edge Cases

- Unknown operation or alert, mismatched identifiers, duplicate message, corrupted persisted data, future or stale observation.
- A response is lost after the effect; a timeout does not establish that no effect happened.
- A provider is missing or has the wrong contract version; startup refuses.

## Requirements

### Functional Requirements

- **FR-001**: The Orchestrator MUST derive stable operation identifiers from the alert and message content, and address sends and observations using those identifiers and a nonempty message.
- **FR-002**: Providers MUST report observations, not decide whether a launch advances, holds or rolls back.
- **FR-003**: An identical operation MUST NOT produce a duplicate effect; conflicting reuse MUST be refused or safely held without a second effect.
- **FR-004**: An unknown send outcome MUST be reconciled by observation before retry; absent, pending, failed, unknown, late, future or invalid observations MUST NOT count as success.
- **FR-005**: An error or timeout MUST hold or refuse; an alert failure MUST NOT authorize progress.
- **FR-006**: Disk simulation, an external-service mock with no network, and an in-memory fake MUST pass the same alert behavior suite and foundation conformance kit.
- **FR-007**: The provider MUST use supplied time for deterministic observations and preserve disk simulation across restart.
- **FR-008**: Provider isolation, version checks and validation MUST use the foundation host; the implementation MUST NOT depend on other capability PRs.

### Key Entities

- **Alert**: A stable identifier and message to be simulated.
- **Operation**: Stable identifier for a send and its reconciliation, bound to its alert and message.
- **Observation**: Matching identifiers, state and observation time, interpreted by the host.

## Out of Scope

- Real vendor, actual messaging, network access, tokens, and filesystem or network sandboxing.
- Launch orchestration, persisting launch facts, and notifying a real person.
- Other capability providers and end-to-end launch simulation.

## Deployment Context

The company's Orchestrator selects a trusted provider through the foundation host. Its process receives declared environment variables only; this is not filesystem or network isolation. The included providers are simulations.

## Critical Invariants

- **CI-001**: Unconfirmed or invalid alert delivery never counts as success (FR-004, FR-005).
- **CI-002**: Retrying the same operation never duplicates an alert, including after an uncertain response (FR-003, FR-004).

## Success Criteria

### Measurable Outcomes

- **SC-001**: All three providers pass the same alert behavior and foundation conformance suites.
- **SC-002**: Each named failure returns a hold or refusal, and tests fail if uncertainty is treated as success.
- **SC-003**: A lost response is reconciled without a duplicate effect; the test fails if duplicate protection is removed.
- **SC-004**: The disk provider observes the same sent operation after recreation.

## Assumptions

- The foundation PR may change before merge; its final schemas and kit are authoritative and will be rechecked after rebasing.
- The later launch PR persists the facts and calls a person; this PR proves safe results without claiming that integration exists.
