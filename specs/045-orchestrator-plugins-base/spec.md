# Feature Specification: Orchestrator plugin foundation

**Feature Directory**: `specs/045-orchestrator-plugins-base`

**Created**: 2026-12-12

**Status**: Implemented; clarified by the lead

**Input**: Foundation for the five Orchestrator capability plugins.

## Clarifications

### Session 2026-12-12

- Q: What security boundary is required to ensure a provider cannot access another capability or its secrets? → A: Each company-selected, trusted provider runs in a separate process with a clean environment containing only its declared variables, without inherited Orchestrator handles. The host forwards only its declared capability. This does not isolate files or network; a filesystem/network sandbox is a follow-up outside this goal.
- Q: Does the base need to persist hold and person-notification facts, or only return a safe result for future launch orchestration to persist? → A: Return a typed hold or refusal with a reason; the launch PR persists the hold and person-notification facts.

## User Scenarios & Testing

### User Story 1 - Configure a provider (Priority: P1)

A harness engineer chooses a provider for a capability without changing Quatilo.

**Independent Test**: Load an independently authored provider from a workspace and invoke it.

**Acceptance Scenarios**:

1. **Given** a compatible declared provider, **When** the Orchestrator starts and invokes it, **Then** the operation reaches that provider and its response is validated.
2. **Given** an absent provider or incompatible contract version, **When** the Orchestrator starts, **Then** it refuses to start.

### User Story 2 - Keep failures safe (Priority: P1)

A harness engineer can rely on uncertain provider results never being treated as successful.

**Independent Test**: Exercise each failure through the provider boundary.

**Acceptance Scenarios**:

1. **Given** an error, timeout, invalid output, or missing, late or unknown signal, **When** it is interpreted, **Then** a typed hold with a reason code is returned; the launch PR persists it and calls a person.
2. **Given** two providers with distinct declared variables, **When** each runs, **Then** each receives only its own declared variables.

### User Story 3 - Implement independently (Priority: P2)

A provider author can implement and verify a capability against a shared contract.

**Independent Test**: Run a shared conformance kit against an independent example provider.

**Acceptance Scenarios**:

1. **Given** a third-party example outside Quatilo's packages, **When** its provider is loaded and tested, **Then** it passes conformance without modifications to Quatilo.
2. **Given** the five capability contracts, **When** the capability implementations are developed, **Then** each can be built on this foundation without relying on the other four.

### Edge Cases

- A provider returns malformed or unexpected data, never answers, or fails during an operation.
- An external effect has an unknown outcome and must not be repeated blindly.
- A configuration names unavailable packages or unsupported contract versions.

## Requirements

### Functional Requirements

- **FR-001**: The workspace MUST declare the provider for each configured capability in one place.
- **FR-002**: The Orchestrator MUST load declared providers from the workspace's installed packages and refuse absent or incompatible providers at startup.
- **FR-003**: The provider boundary MUST validate requests and responses, enforce a time limit, and forward only the declared capability and variables without inherited Orchestrator handles or environment. Filesystem and network are not isolated.
- **FR-004**: Errors, timeouts, invalid responses, and absent, late or unknown signals MUST return a typed safe hold or refusal with a reason, never count as success. The launch PR persists the hold and calls a person.
- **FR-005**: Contracts MUST cover deployment, flags, experiments, metrics and alerts, and support independent subsequent implementations.
- **FR-006**: A generic conformance kit MUST be usable by a third-party provider without changing Quatilo.
- **FR-007**: Execution scripts MUST remain available for company-defined work independently of capability providers.
- **FR-008**: Provider observations and actions MUST NOT delegate launch decisions to providers.

### Key Entities

- **Capability provider**: An independently installed implementation of one declared capability contract.
- **Workspace declaration**: The selected provider and its declared variable names.
- **Capability contract**: The versioned requests and responses understood by the Orchestrator.

## Out of Scope

- Capability-specific built-in, external-service mock and memory providers.
- Full launch orchestration and the end-to-end simulated launch.
- Real vendors and network access in tests.

## Deployment Context

The Orchestrator runs in the company's environment and loads providers installed by its operators. Providers may interact with production tools.

## Critical Invariants

- **CI-001**: Uncertain or invalid outcomes never count as success (FR-003, FR-004).
- **CI-002**: A provider receives only its declared variables (FR-003).

## Success Criteria

### Measurable Outcomes

- **SC-001**: An independent example provider loads from the workspace and passes the common conformance kit.
- **SC-002**: Deterministic tests cover each listed failure and prove startup refusals and safe holds.
- **SC-003**: Separate capability implementations can use the five defined contracts without depending on each other.

## Assumptions

- Providers are company-selected trusted code, like workspace scripts; their processes do not isolate filesystem or network.
- The subsequent launch PR persists facts and calls a person for a hold.
