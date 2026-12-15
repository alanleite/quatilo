# Feature Specification: Simulated launch

**Feature Directory**: `specs/052-orchestrator-launch-simulation`

**Created**: 2026-12-12

**Status**: Implemented; clarified by the lead

**Input**: Simulate a deterministic launch through the five Orchestrator capabilities and record its decisions, actions and observations.

## Clarifications

### Session 2026-12-12

- Q: How should a recorded request for a person relate to the alert provider when delivery is simulated or cannot be confirmed? → A: Record the request separately from alert delivery; hold until a person acts and never claim unconfirmed delivery.
- Q: How should the three scenarios exercise experimentation without making it mandatory for every launch? → A: Configure and observe an experiment in the example; other launch policies may omit it.
- Q: If alert delivery fails or is uncertain after a threshold breach, should the controller still disable the flag and request rollback? → A: Yes. Perform independent safety actions, record the alert failure and call a person; never blindly repeat an uncertain alert.

## User Scenarios & Testing

### User Story 1 - A healthy change reaches its target (Priority: P1)

A harness engineer runs a local simulation of an approved change and sees a trace of its launch.

**Independent Test**: Run the healthy scenario and compare its ordered facts and final state against the declared rollout policy.

**Acceptance Scenarios**:

1. **Given** a valid approved launch configuration and fresh healthy observations, **When** the simulation runs, **Then** it records deployment, observations and decisions, and reaches the configured 100% flag exposure.
2. **Given** recorded facts from the run, **When** the same scenario is replayed without calling providers, **Then** it yields the same decisions and final state.

### User Story 2 - A breached guardrail protects the change (Priority: P1)

A harness engineer observes the controller stop exposure and restore the previous deployment when the declared threshold is exceeded.

**Independent Test**: Run the breached-threshold scenario and inspect its recorded actions and observations.

**Acceptance Scenarios**:

1. **Given** an observed metric beyond the approved rollback threshold, **When** the controller evaluates it, **Then** it records the decision, sends an alert, disables the flag and requests rollback to the declared previous version.
2. **Given** a failed, unknown or unconfirmed safety action, **When** it is evaluated, **Then** it is not reported as successful and a person is called.

### User Story 3 - Unknown does not advance (Priority: P1)

A harness engineer can inspect why an uncertain launch was held.

**Independent Test**: Run the missing-metric scenario and confirm no further exposure or success is recorded.

**Acceptance Scenarios**:

1. **Given** a required metric is absent, **When** the controller evaluates the launch, **Then** it records a hold and a request for a person, without advancing exposure.
2. **Given** a signal is late, unknown or invalid, or a capability errors or times out, **When** it is evaluated, **Then** the same safety rule applies.

### User Story 4 - Explore all three scenarios (Priority: P2)

A person runs one documented command on their own machine to see the scenarios and their facts without a vendor or credentials.

**Independent Test**: Execute the documented command in a clean local environment and check that it displays each scenario's trace and outcome.

**Acceptance Scenarios**:

1. **Given** the repository's documented prerequisites, **When** the person runs the command, **Then** the healthy, breached-threshold and missing-metric scenarios execute locally and list the recorded facts.

### Edge Cases

- A plugin is missing or incompatible; the launch is refused rather than assumed healthy.
- A response to an effect is lost; the outcome is uncertain and the effect must not be repeated blindly.
- An alert cannot be confirmed; the controller must not treat that failure as proof that a person was notified.
- An observation is malformed, for another target, outside its window, stale, future or unknown.
- A run restarts or receives a duplicate fact after an action was requested.

## Requirements

### Functional Requirements

- **FR-001**: The Orchestrator MUST use the five capability boundaries for deployment, flags, experiments, metrics and alerts, without embedding provider-specific decisions.
- **FR-002**: Launch progression, hold, disable and rollback decisions MUST be deterministic and use the approved launch configuration and recorded observations.
- **FR-003**: Every launch observation, action and decision, including a hold and request for a person, MUST be persisted as a fact sufficient to reconstruct the decision.
- **FR-004**: Replay of the same ordered facts MUST reproduce the same decisions and state without executing external actions again.
- **FR-005**: A missing, late, unknown or invalid signal, capability error or timeout MUST hold the change and record a request for a person, never count as success.
- **FR-006**: An action whose outcome is uncertain MUST NOT be blindly repeated; the controller MUST reconcile the operation or hold for a person.
- **FR-007**: A breached rollback threshold MUST lead to the alert, flag disable and rollback actions, with their observed outcomes and failures recorded.
- **FR-008**: Healthy observations MUST allow the configured rollout to reach 100% without hard-coding a company's lifecycle as the only supported one.
- **FR-009**: A documented local command MUST run the three scenarios without real vendor access or credentials and present their ordered facts and outcomes.
- **FR-010**: The controller MUST receive time and identifiers as inputs through existing boundaries, never obtain them from hidden clocks or randomness in its decision logic.
- **FR-011**: A repeated fact or interrupted run MUST NOT duplicate a previously recorded effect.
- **FR-012**: A request for a person MUST be recorded separately from alert delivery and MUST NOT claim delivery without confirmation.
- **FR-013**: A failed or uncertain alert MUST NOT prevent independent flag disable and rollback safety actions; its failure and a person request MUST be recorded.
- **FR-014**: The example scenarios MUST exercise experiment configuration and observation; other launch policies MAY omit experimentation.

### Key Entities

- **Launch configuration**: Approved service, version, previous version, flag, observation and guardrail settings and rollout policy.
- **Launch run**: One progression of a change with a current state and outstanding effects.
- **Launch fact**: An immutable, ordered observation, decision, action or person-request record.
- **Capability observation**: A validated, time-qualified answer from one provider.

## Out of Scope

- Real vendor integration, real production deployment and real notifications to people.
- Adding capability-specific providers or changing their independent PRs.
- Exposing flags or metrics to company apps through Studio.

## Deployment Context

The simulation runs locally against the five simulated capabilities without network credentials. The same Orchestrator decisions are designed for company-controlled production environments.

## Critical Invariants

- **CI-001**: Missing, invalid, stale or unknown required evidence never advances a launch (FR-002, FR-005).
- **CI-002**: An uncertain effect is never repeated blindly, including after replay or restart (FR-004, FR-006, FR-011).

## Success Criteria

### Measurable Outcomes

- **SC-001**: One command runs all three named scenarios and prints their ordered facts and outcomes without a real provider or token.
- **SC-002**: Tests verify the healthy scenario reaches 100%, the threshold scenario alerts, disables and rolls back, and the missing-metric scenario holds and requests a person.
- **SC-003**: Replay of each scenario's facts yields exactly the original decisions and final state, with no repeated effect.
- **SC-004**: Deterministic tests reject stale, unknown and malformed observations, provider failures, duplicate facts and uncertain action outcomes as successes.
- **SC-005**: Checks prove the Orchestrator reaches capability implementations only through ports and has no hidden time or randomness in its pure domain.

## Assumptions

- Capability contracts and providers are those finally supplied by the five independent PRs on the base; Phase B reconciles their actual interfaces.
- The simulated scenarios use declared examples, not a mandatory lifecycle for all companies.
- A person request is separate from confirmation of alert delivery.
- Experiments are exercised in the example and optional for other launch policies.
- Independent safety actions continue when an alert fails or is uncertain.
