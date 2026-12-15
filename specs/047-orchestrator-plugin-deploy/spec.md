# Feature Specification: Orchestrator deploy provider

**Feature Directory**: `specs/047-orchestrator-plugin-deploy`

**Created**: 2026-12-12

**Status**: Implemented; clarified under delegated authority

**Input**: The Deploy capability of the Orchestrator plugins goal.

## Clarifications

### Session 2026-12-12

- Q: How are action identifiers reused? → A: Repeating the identical operation and target returns the existing action without another effect; a conflicting reuse is refused without an effect.
- Q: How is a rollback target chosen? → A: The request supplies the target version; the provider does not infer it.
- Q: What happens to concurrent or damaged simulation state? → A: Concurrent writes are serialized or refused without loss; damaged or unavailable storage never counts as success.

## User Scenarios & Testing

### User Story 1 - Deploy and roll back safely (Priority: P1)

A harness engineer configures a deploy provider so that the Orchestrator can request and observe a service version in a named environment without delegating launch decisions.

**Why this priority**: Deployment and recovery require an observed effect rather than an assumed success.

**Independent Test**: Request deploy and rollback actions, then observe each action and its target.

**Acceptance Scenarios**:

1. **Given** a service, environment, version and unique action identifier, **When** a deploy is requested, **Then** its result identifies the same action and target and reports the observed state and time.
2. **Given** an explicit rollback target and action identifier, **When** rollback is requested and observed, **Then** its result identifies the same action and target and reports the observed state and time.
3. **Given** a provider result, **When** the Orchestrator interprets it, **Then** the provider does not decide whether to advance, hold or revert the launch.

### User Story 2 - Resolve uncertain effects (Priority: P1)

A harness engineer can investigate an action whose response was lost without blindly repeating the action.

**Why this priority**: Repeating an effect that may already have happened can damage a live service.

**Independent Test**: Lose an action response, observe by its original identifier and verify that no retry is authorized without reconciliation.

**Acceptance Scenarios**:

1. **Given** an action whose outcome is uncertain, **When** it is observed by its identifier and target, **Then** the observed outcome is returned or the result remains unknown.
2. **Given** an error, timeout, missing, late, future, unknown, mismatched or malformed result, **When** it is interpreted, **Then** it holds or refuses, never counts as success, and an action that may have run is not blindly repeated.
3. **Given** an unavailable provider or incompatible contract version, **When** the Orchestrator starts with that provider declared, **Then** it refuses to start.

### User Story 3 - Exercise interchangeable providers (Priority: P2)

A harness engineer can exercise a built-in simulation, an external-service mock and an in-memory fake against the same deploy contract.

**Why this priority**: The three implementations must offer the same observable behavior without contacting a vendor.

**Independent Test**: Run one shared deploy conformance suite against all three implementations.

**Acceptance Scenarios**:

1. **Given** each of the three providers, **When** the same deploy, rollback, observation and failure scenarios run, **Then** each satisfies the same contract.
2. **Given** a simulated action, **When** the built-in provider is reopened, **Then** its recorded effects remain observable.
3. **Given** repeated identifiers or targets, **When** actions and observations are exercised, **Then** the contract preserves their identity and scope.

### Edge Cases

- An action's response is lost after the effect; its observation remains unknown.
- An observation refers to a different service, environment, version or action.
- A provider reports a failed or pending action, or no action is known for an identifier.
- An invalid or conflicting action identifier must not cause an unrelated effect to be mistaken for the requested action.
- The simulated provider's stored state cannot be read or written.
- A stale simulation lock causes a safe refusal rather than a guessed recovery.
- The simulated rollback target need not have been previously deployed; it represents a requested version, not a real deployment system.

## Requirements

### Functional Requirements

- **FR-001**: The Orchestrator MUST use the versioned deploy capability contract for deploy, rollback and observation, identifying the service, environment, version and action as specified by the foundation.
- **FR-002**: Deploy and rollback MUST identify their actions, and observation MUST support reconciling an action by its identifier without blindly repeating it.
- **FR-003**: A built-in provider MUST simulate effects on persistent local storage; an external-service mock and an in-memory fake MUST provide the same deploy contract without real network or vendor access.
- **FR-004**: All three providers MUST pass the same deploy conformance suite, including target isolation, action identity, observation and failure scenarios.
- **FR-005**: Errors, timeouts, absent, late, future, unknown, mismatched or invalid observations MUST hold or refuse, never count as success. An uncertain dispatched effect MUST remain marked as potentially applied.
- **FR-006**: The provider MUST report observations and effects only; the Orchestrator domain owns launch decisions. Launch facts and person notification remain the responsibility of the later launch capability.
- **FR-007**: Service, environment, version and action identifiers MUST remain stable and must not be conflated across targets.
- **FR-008**: Missing or incompatible configured providers MUST prevent startup through the foundation's guardrails.
- **FR-009**: Tests MUST use synthetic data and no tokens, real providers or network.
- **FR-010**: Reusing an identifier for the identical operation and target MUST return the existing action without another effect; conflicting reuse MUST refuse without an effect.
- **FR-011**: Concurrent simulation writes MUST serialize or refuse without losing effects; unreadable or damaged state MUST NOT count as success.

### Key Entities

- **Deploy target**: A service, environment and requested version.
- **Deploy action**: A deploy or rollback request with an identifier used to reconcile its outcome.
- **Observation**: A target, action, state and observation time, or an uncertain outcome.
- **Provider**: An implementation of the deploy contract, selected through the foundation.

## Out of Scope

- Other capability providers and the end-to-end launch orchestration.
- Real deployment vendors, real service calls and credentials.
- Provider filesystem or network sandboxing.

## Deployment Context

The Orchestrator runs in the company's environment with company-selected trusted providers. The built-in provider and mock simulate deployment only; neither deploys a real service. Provider process isolation does not imply filesystem or network isolation.

## Critical Invariants

- **CI-001**: Uncertain, invalid or mismatched deploy outcomes never count as success (FR-005).
- **CI-002**: Identical action identifiers do not produce a second simulated effect and mismatched identifiers or targets never return an applied observation (FR-002, FR-005, FR-007, FR-010). The launch PR owns retry policy.

## Success Criteria

### Measurable Outcomes

- **SC-001**: One shared suite passes against all three providers, covering deploy, rollback, observation and action identity.
- **SC-002**: Deterministic tests prove each listed failure yields a hold or refusal, not success, including uncertainty after dispatch.
- **SC-003**: Reopening the built-in simulation preserves an action's observable effect.
- **SC-004**: Missing or incompatible configured providers fail startup; no test uses a real vendor, network or token.
- **SC-005**: Breaking either critical invariant causes its associated deterministic proof to fail.

## Assumptions

- The foundation's deploy contract and common guardrails are the only prerequisite; other capability PRs are independent.
- Foundation PR #85 is the prerequisite; the branch is rebased onto its commit `96b49e4`.
- The later launch PR persists facts, calls a person and demonstrates replay; this feature does not claim those behaviors.
