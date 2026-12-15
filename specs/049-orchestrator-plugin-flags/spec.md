# Feature Specification: Orchestrator feature flags

**Feature Directory**: `specs/049-orchestrator-plugin-flags`

**Created**: 2026-12-12

**Status**: Implemented

**Input**: A flag capability independent of the other capability providers, based on the plugin foundation.

## Clarifications

### Session 2026-12-12

- Q: What can an observation confirm after another change to the same flag? → A: Only the current operation can be confirmed; an absent or superseded operation remains unknown.
- Q: What happens when an operation identifier is reused with different input? → A: The provider must not change the flag or report success.
- Q: Are fractional exposure percentages valid? → A: Yes, when within 0–100, matching the base contract.
- Q: Where is simulated state kept? → A: Outside the read-only workspace, surviving separate provider processes; the fake uses memory.

## User Scenarios & Testing

### User Story 1 - Change and observe exposure (Priority: P1)

A harness engineer selects a flag provider and observes changes to a stable flag name in an environment without delegating rollout decisions to the provider.

**Why this priority**: A change must be verifiable before a later launch can rely on it.

**Independent Test**: Set and observe flag exposure with each provider through the same contract suite.

**Acceptance Scenarios**:

1. **Given** a named flag and environment, **When** an exposure percentage from 0 through 100 is set, **Then** the observed result identifies that flag, environment, operation and percentage.
2. **Given** a completed change, **When** its operation is observed later, **Then** the provider reports its outcome for the same flag and environment.
3. **Given** different flag names or environments, **When** one is changed, **Then** the others do not change.
4. **Given** a fractional percentage in range, **When** it is set and observed, **Then** it is preserved exactly.

### User Story 2 - Keep uncertain changes safe (Priority: P1)

A harness engineer can determine whether a flag change took effect without repeating an uncertain operation blindly.

**Why this priority**: An unverified exposure must never authorize a launch.

**Independent Test**: Inject each failure and attempt reconciliation through the provider boundary.

**Acceptance Scenarios**:

1. **Given** an error, timeout, missing, delayed, unknown, malformed or mismatched response, **When** the Orchestrator interprets it, **Then** it holds or refuses, never reports success.
2. **Given** an operation whose response was lost, **When** it is observed by the same operation identifier, **Then** the result is either verified or remains unknown; the operation is not retried blindly.
3. **Given** an operation that has been superseded, **When** it is observed, **Then** it is unknown rather than confirmation of the current exposure.
4. **Given** an operation identifier reused for different input, **When** a change is requested, **Then** it never alters state or reports success.

### Edge Cases

- Exposure at 0 and 100 is valid; values outside this range are refused.
- A missing flag, unknown operation, wrong flag or environment, unexpected percentage and invalid or stale timestamp never imply success.
- A provider or contract version missing at startup is refused by the foundation.
- Concurrent changes and interrupted or corrupt storage must not silently lose state or report success.

## Requirements

### Functional Requirements

- **FR-001**: The Orchestrator MUST address flags using stable company-selected names and environments.
- **FR-002**: A provider MUST accept an exposure change with an operation identifier and support observing the operation and its percentage later.
- **FR-003**: The Orchestrator MUST verify the requested flag, environment, operation, percentage, state and observation freshness before reporting success.
- **FR-004**: An error, timeout, absent, late, unknown, invalid or mismatched signal MUST hold or refuse, not succeed; an uncertain effect MUST be reconciled before any retry.
- **FR-005**: A disk simulation, an external-service mock without network, and an in-memory fake MUST pass the same flag conformance suite using the foundation's kit.
- **FR-006**: Providers MUST observe and act only; rollout decisions remain with the Orchestrator's pure domain.
- **FR-007**: The capability MUST be independently testable without the other four providers, real vendors, network or tokens.
- **FR-008**: A superseded or absent operation MUST be unknown, and reusing an operation identifier with different input MUST NOT change the flag or report success.
- **FR-009**: The simulated providers MUST retain state across provider processes outside the workspace and MUST NOT report success after an unsafe storage or concurrency failure.

### Key Entities

- **Flag**: A stable name scoped to an environment, with an exposure percentage.
- **Flag operation**: An identified requested change and its observed outcome.
- **Observation**: The target, operation, percentage, state and observation time.

## Out of Scope

- A launch loop, persisted launch facts, person notification, and end-to-end launch scenarios.
- Real vendors, network, tokens, Studio flag APIs and app-side flag evaluation.
- Filesystem or network sandboxing for trusted plugins.

## Deployment Context

The Orchestrator loads a company-selected trusted provider in a separate process through the foundation. Tests use synthetic data and no real network or credentials. The disk provider simulates state and is not a production flag service.

## Critical Invariants

- **CI-001**: An uncertain, invalid or mismatched observation never counts as success (FR-003, FR-004).
- **CI-002**: An effect with an unknown outcome is not repeated blindly (FR-004).

## Success Criteria

### Measurable Outcomes

- **SC-001**: One common suite passes for the disk simulation, external-service mock and in-memory fake, including setting and later observing 0, an intermediate percentage and 100.
- **SC-002**: Deterministic tests exercise each listed failure and assert hold or refusal, never success.
- **SC-003**: A lost response can be reconciled by its operation identifier without issuing the change again.
- **SC-004**: Tests show flags and environments stay independent and provider results cannot choose rollout actions.

## Assumptions

- Foundation PR #85 provides the host, versioned contract, validation, deadline, startup refusal and generic conformance kit.
- The later launch capability records facts and calls a person after a hold.
