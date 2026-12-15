# Feature Specification: Orchestrator experiment providers

**Feature Directory**: `specs/051-orchestrator-plugin-experiments`

**Created**: 2026-12-12

**Status**: Implemented

**Input**: The experiments handoff in the Orchestrator plugins goal.

## User Scenarios & Testing

### User Story 1 - Configure and assign an experiment (Priority: P1)

A harness engineer can simulate an experiment with stable variants and reproducible assignments without a vendor.

**Independent Test**: Configure an experiment, assign several subjects, restart the provider and repeat the assignments.

**Acceptance Scenarios**:

1. **Given** a valid experiment and unique named variants, **When** it is configured and observed by operation identifier, **Then** its observed configuration matches the request.
2. **Given** an unchanged configuration and a stable subject, **When** assignment is repeated, including after provider restart, **Then** the same configured variant is returned.
3. **Given** the same test scenario, **When** the disk simulator, external-service mock and memory fake execute it, **Then** each passes the same experiments conformance suite.

### User Story 2 - Handle uncertainty safely (Priority: P1)

A harness engineer can tell when an experiment is not safe to use, rather than mistakenly advancing a launch.

**Independent Test**: Send failed, absent, delayed, unknown, mismatched and invalid responses through the host with a controlled time.

**Acceptance Scenarios**:

1. **Given** an error, timeout, absent, late, future, unknown or invalid observation, **When** the host interprets it, **Then** it holds or refuses, never succeeds.
2. **Given** an uncertain configuration effect, **When** its operation is observed, **Then** the same operation is reconciled or remains unknown; it is not blindly repeated.
3. **Given** an assignment for an unknown experiment or a variant outside its configuration, **When** the result is checked, **Then** it does not count as success.

### Edge Cases

- Duplicate or fewer than two variants, empty names, reused operation identifiers with different payloads, and unknown experiments are refused or held.
- A configuration change does not promise to preserve earlier assignments; a repeated identical configuration does.
- A missing or incompatible installed provider refuses startup through the foundation host.
- The host does not assert filesystem or network sandboxing of trusted providers.

## Requirements

### Functional Requirements

- **FR-001**: The experiment provider MUST configure named experiments with at least two distinct stable variant names and an operation identifier.
- **FR-002**: It MUST assign each stable subject deterministically to a configured variant for the same experiment configuration, including after restart.
- **FR-003**: It MUST observe configuration effects by experiment and operation identifier; repeating the same operation with identical input MUST NOT apply another effect, and reusing an identifier with different input MUST NOT overwrite its original outcome.
- **FR-004**: A disk simulator, network-free external-service mock and in-memory fake MUST pass the same experiment conformance suite based on the foundation kit.
- **FR-005**: The host MUST hold or refuse errors, timeouts, missing, stale, future, unknown, invalid or mismatched results, including an assignment not in the known configuration or associated with a different ordered configuration; no uncertain result may count as success.
- **FR-006**: An uncertain dispatched configuration MUST remain potentially applied and MUST be reconciled before any further configuration of that experiment, including one using a different operation identifier; an unknown observation remains a hold.
- **FR-007**: Providers MUST observe and act only; launch, rollback, notification and policy decisions remain outside providers.
- **FR-008**: The simulations MUST need no real vendor, network or token, and MUST NOT depend on other capability PRs.

### Key Entities

- **Experiment**: Stable name and ordered, unique variant names.
- **Subject assignment**: The experiment and stable subject identity associated with a configured variant.
- **Configuration operation**: Identifier, requested configuration and observed outcome used for reconciliation.

## Out of Scope

- Real experimentation vendors, network calls and production credentials.
- Statistical analysis, metrics, exposure collection and launch orchestration.
- Stable assignments across changed experiment configurations or weighted allocation.
- Writing launch facts and calling a person; these belong to the later launch capability.

## Deployment Context

The company's Orchestrator loads a company-selected provider in the foundation's isolated process environment. Trusted provider code is not sandboxed from files or network. The included providers are simulations, not real external integrations.

## Critical Invariants

- **CI-001**: Uncertain, invalid or mismatched observations never count as success (FR-005).
- **CI-002**: An unknown configuration effect is not blindly retried or replaced by a conflicting operation (FR-003, FR-006).

## Success Criteria

### Measurable Outcomes

- **SC-001**: All three providers pass one shared suite covering configure, assignment, observation, persistence where applicable and operation reconciliation.
- **SC-002**: Tests demonstrate safe hold or refusal for every failure in FR-005 and startup refusal for missing or incompatible packages.
- **SC-003**: Assignment tests demonstrate repeatability across restarts and that results are members of the configured variants.
- **SC-004**: The feature is independently testable on the foundation, without a second capability or real external service.

## Assumptions

- The feature is based on the version 1 contract and conformance kit in the open foundation PR #85.
- Variant order is part of a configuration; equal allocation is sufficient for this simulation and does not implement the full experiment design in an approved spec.
- The foundation returns typed holds and refusals; the later launch work records facts and calls a person.
