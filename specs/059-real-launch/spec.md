# Feature Specification: Approved launch with protection

**Feature Directory**: `specs/059-real-launch`

**Created**: 2026-12-14

**Status**: Implemented in slices: this spec's provider evidence, then specs 064, 071 and 072

**Input**: Implement the approved launch design from architecture pull requests #96 and #97, using simulated providers. Deliver the final product-metric A/B comparison separately.

**Delivery boundary**: This feature is the first independently reviewable slice of PR 1: the simulated capability contracts and provider behavior needed to identify launch resources, bind experiment assignment to flag targeting, and return group evidence. It does not activate a launch or connect to `orchestrator serve`. The later stacked slices deliver the approved definition and merge gate, the durable controller and Studio, and the complete isolated demonstration. Together they implement the PR 1 behavior below; this slice covers the provider-boundary portions of FR-003, FR-005, FR-009 and FR-016. The direction and absolute-difference decision of FR-006 and the remaining requirements belong to later slices, not claims about this one.

## Clarifications

### Session 2026-12-14

- Q: Who may answer a launch request? → A: Only a person holding a workspace-configured role for the decision; record the roles held at the time.
- Q: What can a person do when a launch is held by missing or unsafe evidence? → A: Disable and roll back or request a new check; never ignore invalid evidence, and continue only on valid evidence.
- Q: What happens after a healthy observation window before the separate product comparison is delivered? → A: Keep the split, record that the comparison is pending, and allow only safe disabling; do not promote to 100%.
- Q: How is a protection breach calculated? → A: Use the metric's approved direction and absolute difference; zero is a valid value.
- Q: What is real in the end-to-end demonstration? → A: Run Studio, execution, merge and launch in an isolated disposable Quatilo environment with a demonstration repository, simulated local code host, clock and providers; do not touch Quatilo Prod, a pilot company's installation or real GitHub.
- Q: What happens to existing executions without a launch definition? → A: Launch is explicitly selected by a workspace flow or execution; executions without it continue to work.
- Q: How does experiment assignment relate to the flag? → A: Extend simulated contracts and providers to bind and verify experiment, variant and flag; do not claim application-side flag evaluation.
- Q: Which observations count as anomalous or insufficient? → A: The approved definition declares minimum sample evidence and anomaly rules; a provider unable to confirm them causes a hold and person request.

## User Scenarios & Testing

### User Story 1 - Launch only what people approved (Priority: P1)

An engineer and product person approve the spec and its launch definition together. Their change reaches a launch only after its implementation and every required merge finish.

**Why this priority**: A launch must not expose changes with unapproved rules or incomplete code.

**Independent Test**: Approve a version with both files, execute a change with controlled provider and merge outcomes, and inspect the recorded launch and its inputs.

**Acceptance Scenarios**:

1. **Given** a spec round, **When** it writes its version, **Then** `spec.md` and `rollout.json` belong to the same version and people can approve both together.
2. **Given** the approved definition names a metric or flag, **When** the pre-merge check cannot confirm that it exists, **Then** merge is blocked with the reason.
3. **Given** a change has several pull requests, **When** some but not all merge, **Then** no launch starts; once all merge, one launch is admitted using the approved files and their frozen hashes.
4. **Given** an unapproved, changed, missing or mismatched definition, **When** work or launch would use it, **Then** it does not advance.

### User Story 2 - Protect a long-lived launch (Priority: P1)

A product person sees a launch stay at its approved fixed A/B split while the Orchestrator checks its protection metrics, even across a restart.

**Why this priority**: Protection must work throughout the observation window and never treat missing evidence as health.

**Independent Test**: Launch with a controlled clock and provider readings, advance through checks and restart the Orchestrator between them.

**Acceptance Scenarios**:

1. **Given** an approved split, **When** the launch begins, **Then** the experiment provider creates and confirms it, assigns subjects, and the split stays fixed through the minimum window.
2. **Given** a scheduled or final check, **When** the treatment group is worse than the control beyond its approved limit, **Then** that launch disables its flag, rolls back and alerts, observing each effect.
3. **Given** a service-wide protection breach occurs, **When** active launches of the service are checked, **Then** all are held for a person; a group breach additionally rolls back only its own launch.
4. **Given** missing, stale, late, invalid, anomalous or unknown evidence, or a sample that does not meet the approved minimum, **When** a check is due, **Then** the affected launch holds and requests a person instead of advancing.
5. **Given** an unfinished launch and a restart, **When** the Orchestrator resumes, **Then** it preserves its waiting time and recorded decisions, reconciles uncertain effects and continues without duplicating them.

### User Story 3 - Keep launches apart and people in control (Priority: P1)

A person sees the status of each launch and answers its current request; a second launch in the same area waits its turn.

**Why this priority**: Concurrent changes must not interfere with one another or act on an obsolete human decision.

**Independent Test**: Start launches in the same and different areas, trigger a hold and answer through Studio with current and stale request identities.

**Acceptance Scenarios**:

1. **Given** an active or held launch, **When** another launch enters its area, **Then** its wait is recorded and it starts in arrival order only when earlier launches finish or roll back; launches in different areas can run concurrently.
2. **Given** a current request for a person, **When** an authorized person makes an allowed decision in Studio, **Then** the decision is recorded against that request for the Orchestrator to act on.
3. **Given** an older request, including one replaced by a hold or protection, **When** a person submits a decision against it, **Then** Studio refuses the decision and no effect follows.
4. **Given** a launch, **When** a person opens its Studio Web view, **Then** its stage, readings, waiting state, requests, outcomes and available actions are visible.
5. **Given** a healthy final check, **When** the window ends before product comparison is available, **Then** the split remains fixed, the launch records that it awaits comparison, and a person may disable it but cannot promote it.

### User Story 4 - Demonstrate the complete path (Priority: P2)

A harness engineer runs a documented demonstration in the Quatilo environment, not a pilot company's installation, using a demonstration app and simulated providers and time.

**Why this priority**: An end-to-end demonstration makes the integration and its limitations observable.

**Independent Test**: Follow the documented command or procedure from a change through spec approval, execution and merge, and observe a protection breach and rollback or a person's final decision.

**Acceptance Scenarios**:

1. **Given** the documented prerequisites, **When** the engineer runs the demonstration, **Then** a change passes through a spec containing `rollout.json`, human approval, execution, merge and a scheduled launch under a simulated clock.
2. **Given** a configured group-protection breach, **When** its check runs, **Then** the demonstration shows the recorded breach, disabled flag and observed rollback, or shows an explicitly chosen person-decision path at the end.

### Edge Cases

- A provider cannot establish whether a metric or flag exists before merge.
- A pull request merges but another fails, or a merge response is lost.
- A scheduled observation is not yet due, stale, future, invalid, missing or for the wrong service, experiment, group or window.
- A service-wide breach and a group breach occur in the same check; an alert fails while independent protective actions remain possible.
- An action outcome is unknown, a process stops after requesting it, or a fact is delivered twice.
- Several launches arrive simultaneously in one area, or an active launch is held for a person.
- A request becomes stale between its display and a person's decision, or the artifact is archived.

## Requirements

### Functional Requirements

- **FR-001**: The spec round MUST produce `spec.md` and `rollout.json` in the same version, whose approval binds both exact file contents.
- **FR-002**: The Orchestrator MUST use the approved immutable files and hashes for the execution and launch, and refuse missing, stale, unapproved or mismatched inputs.
- **FR-003**: Before any merge, the Orchestrator MUST ask the selected metrics and flags capabilities whether each named metric and flag exists; a missing, invalid or unknown answer MUST block merge.
- **FR-004**: A separate launch MUST start only after all pull requests for the execution are successfully merged, and duplicate events MUST NOT start it twice.
- **FR-005**: The launch MUST create and verify an A/B experiment through the experiments capability, with a fixed approved split and provider-assigned subjects; it MUST maintain that split throughout the approved minimum observation window. The capability contracts and simulations MUST bind and verify the experiment, treatment variant and flag; they MUST NOT claim application-side evaluation.
- **FR-006**: At every scheduled check and at the end of the window, the Orchestrator MUST compare each approved group protection metric for treatment B against control A of the same experiment, and apply its approved direction and absolute difference limit. Zero is a valid value.
- **FR-007**: A group protection breach MUST disable that launch's flag, roll it back and alert, recording and verifying each independent effect; an unconfirmed alert MUST NOT prevent independent safety actions.
- **FR-008**: A service-wide protection breach MUST hold all active launches for that service and request a person, without rolling back solely because of that breach. A simultaneous group breach MUST also roll back only the affected launch.
- **FR-009**: Missing, late, stale, future, invalid, anomalous or unknown required observations MUST hold the affected launch and record a request for a person; they MUST NOT count as success. The approved definition declares the minimum sample and anomaly rules; an unconfirmed minimum or rule holds.
- **FR-010**: Launches in an area MUST be serialized in recorded first-in-first-out order; held launches retain their area until finished or rolled back, while different areas may run concurrently.
- **FR-011**: The Orchestrator MUST schedule and resume long-lived launches as part of `orchestrator serve`, retaining due times and waiting without prematurely treating an incomplete observation window as failure.
- **FR-012**: Each launch reading, decision, requested effect, observation, wait, person request, answer and outcome MUST be recorded as facts sufficient to replay the launch without repeating an effect. An uncertain effect MUST be reconciled before retry or held for a person.
- **FR-013**: Studio MUST expose the launch stage, recorded readings, waits and person requests, and accept a decision only for its current request from a person holding a workspace-configured role, recording the decision and roles held as a fact rather than calling the Orchestrator. A person may disable and roll back a held launch or request a new check; continuation requires valid evidence, never an override.
- **FR-014**: Studio Web MUST show the launch and available person actions using Studio's API.
- **FR-015**: A documented, repeatable demonstration MUST exercise real Quatilo Studio, execution, completed merge and timed launch in an isolated disposable environment, with a demonstration repository, simulated local code host, simulated clock and simulated providers, ending in a protection breach and rollback or a person's available decision. It MUST NOT touch Quatilo Prod, a pilot company's installation or real GitHub.
- **FR-016**: This delivery MUST use no real vendor and MUST NOT claim that a simulated provider changed or measured a real application.
- **FR-017**: At a healthy window's end, the launch MUST retain the split and record that it waits for product comparison; a person may safely disable it, but cannot promote it to 100% before the comparison delivery.
- **FR-018**: A workspace flow or execution MUST explicitly select launch behavior; an existing execution without it continues without a launch definition.

### Key Entities

- **Approved launch definition**: `rollout.json`, its version and approved content hash, including the area, service, flag, experiment, protection rules and observation schedule.
- **Launch run**: One change's long-lived launch, linked to its completed execution and approved definition.
- **Launch area queue**: Ordered waiting launches and the active launch holding that area.
- **Observation and action**: A time-qualified provider result or a requested external effect and its verified result.
- **Person request and decision**: A current request with an identity and a person's recorded answer to that exact request.
- **Launch fact**: An immutable record sufficient to reconstruct launch state and decisions.

## Out of Scope

- The final product-metric A/B results and side-by-side comparison, reserved for PR 2.
- Real vendor integrations, real notifications and claims of real production deployment.
- Automatic statistical decisions, gradual ramps, holdouts and exclusive layers.
- Launch admission, merge gating, long-lived controller, Studio actions and the end-to-end demonstration in this first slice; subsequent stacked slices deliver them.

## Deployment Context

The Orchestrator and Studio run in a company-controlled Quatilo environment. Signed-in people use the Studio API and reference web app; the workspace selects trusted capability providers. This delivery demonstrates provider effects with simulations in the Quatilo environment, not a pilot company's installation.

## Critical Invariants

- **CI-001**: A provider response for a different metric group, target or time window, or insufficient or unconfirmed evidence, is never accepted as the requested valid observation (FR-009).
- **CI-002**: An experiment or flag response with a different split, experiment, treatment variant or flag is never accepted as the requested configuration (FR-005).

## Success Criteria

### Measurable Outcomes

- **SC-000**: For this slice, deterministic provider and host tests verify resource existence, stable fixed assignment and matching flag targeting, and rejection of insufficient or mismatched evidence, including CI-001 and CI-002.
- **SC-001**: Deterministic tests prove that only the exact approved definition passes the pre-merge checks and starts one launch after every merge succeeds.
- **SC-002**: Deterministic tests advance a controlled clock across scheduled checks and restart, proving fixed allocation, group rollback, service-wide holds, unknown handling and safe reconciliation.
- **SC-003**: Tests cover FIFO ordering, parallel areas, current and stale person requests, and reproduction of launch state and decisions from recorded facts without effects.
- **SC-004**: The documented demonstration exercises the stated path without real vendors and shows its actual simulated outcome.
- **SC-005**: Studio API and web tests cover the visible launch state and authorized action; changed pages are visually reviewed.

## Assumptions

- The approved architecture and the user's explicit order define the launch lifecycle; the final A/B product comparison is a separate delivery.
- Capability contracts and simulations on the base need extension to express existence, experiment splits, targeting, evidence and group observations; their actual behavior must be verified.
