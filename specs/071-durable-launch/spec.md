# Feature Specification: Durable launch with protection

**Feature Directory**: `specs/071-durable-launch`

**Created**: 2026-12-15

**Status**: Implemented; clarified by the lead

**Input**: Connect the launch controller to the running Orchestrator after the admission in [spec 064](../064-rollout-approval/spec.md). Implement the protection and area rules approved in #96 and #97, launch decisions and visibility in Studio, and the disposable end-to-end demonstration. Product comparison follows in a separate slice.

## Clarifications

- **2026-12-15, rollback scope (approved by the maintainer):** A protection breach disables only that launch's flag, confirms it is off, ends and confirms its experiment, and alerts. The deployed service version stays in place. A service-wide deployment reversal is a separate decision for a person through a pending request in Studio. The controller does not execute a service-wide deployment reversal in this slice.
- The launch and person-request ownership follow [Orchestrator](../../docs/architecture/orchestrator.md#production) and [Studio](../../docs/architecture/studio.md#reactions-and-approvals).

## User Scenarios & Testing

### User Story 1 - Start an approved launch and keep it on schedule (Priority: P1)

A product person and an engineer see the exact approved change begin its own launch after the execution completes all checked merges. The launch follows its timetable after a restart.

**Independent Test**: Complete a local execution, restart the Orchestrator before launch start and again between checks, then compare its recorded schedule and provider operations.

1. Given an incomplete, externally merged or legacy execution with no admission, when the Orchestrator processes facts, then no launch starts for it. Given an admission after all checked merges, the Orchestrator starts at most one launch using the admitted version.
2. Given a missing or mismatched approved file, when the launch would perform an effect, then it holds with a visible reason.
3. Given a queued or running launch, when the Orchestrator restarts, then it retains queue order, confirmed effects and due times; a lost response is reconciled before an effect is sent again.
4. Given a valid experiment and flag, when exposure starts, then the provider confirms the approved configuration and independently assigns subjects. The split remains fixed through the full observation window while healthy.
5. Given a valid unconsumed admission recorded before the controller was enabled, when it catches up, then it admits that launch once. Its observation window starts at confirmed exposure, independent of the earlier merge time.

### User Story 2 - Protect a change without reverting unrelated launches (Priority: P1)

A harness engineer knows exactly which change is affected by a protection breach, and a product person sees when a service requires attention.

**Independent Test**: Run two launches in different areas on the same service, queue a third in one of the areas, and supply controlled group and service readings at scheduled and final checks.

1. Given two admissions in one area, when the first is active, held or awaiting a person or comparison, then the second waits and its wait is recorded. It starts in admission order after the first releases the area. Launches in different areas can run together.
2. Given an approved group metric, when a check is due, then the Orchestrator compares treatment and control from this launch's own experiment and window in the approved direction. A finite zero and a difference equal to the threshold do not by themselves breach it.
3. Given a confirmed group breach, when protection runs, then the launch confirms its own flag is off, confirms its experiment ended and raises an alert. Each effect is confirmed separately, and an alert failure does not block the safety actions. The deployed service version does not change.
4. Given a confirmed service-wide breach alone, all active launches of the service hold for a person and none is rolled back. If a group also breaches, only that group's launch is rolled back.
5. Given missing, stale, future, invalid, mismatched, insufficient or anomalous evidence, when a check is due, then the affected launch holds with a reason. Valid evidence on another metric can still independently trigger protection.
6. Given a flag or experiment already held by an active launch, an admission from any area waits without using that resource. An artifact with an admitted or nonterminal launch cannot be archived.

### User Story 3 - See and answer the current launch request (Priority: P1)

A person sees a launch's progress, scheduled protection, pending reason and available decisions in Studio and answers the request currently shown.

**Independent Test**: Hold a simulated launch, inspect Studio using callers with and without the configured role, and answer the request before and after it has been replaced.

1. Given a pending launch request, the existing artifact pending view and Needs me filter expose it to callers with the relevant role. The launch page shows its stage, queue wait, readings, next check and effects.
2. Given a current request and authorized person, Studio records the requested action, actor and roles held at the time. The Orchestrator accepts the action only for that request. An old, unauthorized, archived or duplicate decision does not repeat an effect.
3. Given a hold, a person may request an immediate new check or choose the offered protective action. A new valid observation may clear the hold; no decision treats invalid evidence as valid or bypasses the approved protection.
4. Given a healthy completed window before product comparison ships, the launch waits for comparison at the fixed split and continues protection. It offers safe disable, never promotion to 100%.

### User Story 4 - Demonstrate the entire journey (Priority: P2)

A harness engineer can reproduce an approved change reaching the protection or human-decision path in a disposable Quatilo environment.

**Independent Test**: Follow the documented demonstration with disposable services, a local demonstration repository, scripted session output, a local code host, simulated providers and a clock the demonstration controls.

1. The same change passes through a version with `rollout.json`, a person's approval in Studio, execution, verified merge and launch start. No launch effect is requested before admission.
2. Advancing the clock runs a scheduled check. A confirmed breach shows the protective effects and their outcome, or a hold lets a person make a valid decision in Studio. The record distinguishes simulated outcomes from integrated Quatilo behavior.

### Edge Cases

- Admission replayed or already recorded before the controller is enabled; partially completed merge; unavailable approved bytes.
- Two simultaneous admissions, a held launch retaining its area, and multiple areas affected by a service-wide breach.
- A scheduled check due while the Orchestrator is stopped; continuation after restart without waiting a new full window or treating skipped evidence as valid.
- A provider answer lost after an effect, an alert unavailable during protection, or a flag or experiment shared by otherwise independent launches.
- A request superseded by another hold or protection while a person is answering, including two people answering concurrently.

## Requirements

### Functional Requirements

- **FR-001**: The Orchestrator MUST consume each verified admission once and use its frozen approved version. Absent or inconsistent admission evidence MUST NOT authorize launch.
- **FR-002**: The Orchestrator MUST record waits and preserve first-in-first-out order per area across restart. A held launch keeps its area; unrelated areas can run concurrently.
- **FR-003**: The Orchestrator MUST confirm the fixed experiment and targeting before considering the observation window started. It MUST wait before using a flag or experiment held by another nonterminal launch, including in another area.
- **FR-004**: The Orchestrator MUST preserve due checks and the end of the approved window through restart. It MUST check group and service-wide protection on the schedule, at the end and while an exposed treatment awaits comparison. The current request while awaiting comparison offers safe disable.
- **FR-005**: Each group comparison MUST use its own experiment, group, service, environment and window. Only matching, fresh and valid evidence meeting the approved sample and anomaly rules is usable. Worsening beyond the approved absolute limit breaches.
- **FR-006**: A confirmed group breach MUST disable and confirm that launch's flag, then end and confirm its experiment, and alert independently. It MUST NOT revert the service deployment. A decision that the service itself needs reversal is recorded as a person decision against the relevant Studio request, without invoking a deployment reversal.
- **FR-007**: A service-wide breach MUST hold all affected active launches and request a person without causing any rollback on its own. A simultaneous group breach still protects only its own launch.
- **FR-008**: The Orchestrator MUST preserve decisions, observations, requested effects and known outcomes for replay. Unknown effects MUST be observed before any retry. No unknown or unconfirmed required observation counts as success.
- **FR-009**: Studio MUST publish launch status, readings and current requests through its API and the existing pending workflow. Only a person holding one of the restart roles currently declared for the admitting execution may answer. Studio records roles held at the time and checks the current request; the Orchestrator rechecks its identity, permitted action and the roles against the workspace before acting. Studio MUST refuse archive during a pending admission or nonterminal launch.
- **FR-010**: The Studio Web reference client MUST show the launch and the actions available to the signed-in caller. Rechecking never waives an invalid observation. Before comparison ships, no launch may promote treatment to 100%.
- **FR-011**: The demonstration MUST run the integrated components locally with disposable state and simulated providers, time and code host, without Quatilo Prod, a pilot company's installation, real GitHub or production credentials.

### Key Entities

- **Admission**: Completion evidence for one execution, containing the approved immutable version and verified merges.
- **Launch**: One admitted change, its area and phase, confirmed exposure, scheduled observations, requested effects and terminal outcome.
- **Protection reading**: A group-specific or service-wide observation with a declared identity, time window and evidence quality.
- **Person request**: The current reason, permitted actions and request identity against which Studio records a person's decision.

## Out of Scope

- Final product-metric A/B comparison and decisions to promote treatment based on it.
- Exclusive layers, gradual ramps and automatic statistical decisions.
- Real vendor integrations, production changes and real alert delivery.
- Executing a service-wide deployment reversal. The controller exposes the request, records the authorized person's decision and leaves the service version in place.
- Manual queue reordering or cancellation.

## Deployment Context

The company runs the Orchestrator and Studio in its own environment and selects trusted capability providers. This delivery is tested and demonstrated only with disposable Quatilo components and simulated external dependencies. The approved pair, recorded merge and launch decisions are real Quatilo behavior; exposure and protection effects are simulated and are not proof of application-side evaluation.

## Critical Invariants

- **CI-001**: No launch without one complete, checked admission; replay cannot authorize a second launch or repeat an uncertain effect (FR-001, FR-008).
- **CI-002**: Invalid evidence cannot advance a launch; a service-only breach cannot roll back any launch and a group breach cannot roll back an unrelated launch (FR-005–FR-008).
- **CI-003**: A decision for a stale request cannot cause an effect (FR-009, FR-010).

## Success Criteria

### Measurable Outcomes

- Tests show one launch for replayed valid admission, no launch for a partial merge, and retained area order, due times and action identities after restart.
- Tests distinguish group-only, service-only, simultaneous and unusable evidence; they verify the affected launch identities and all confirmed protective effects.
- Studio tests show which caller sees a request and prove a replaced request has no effect. The Web view shows waiting, current readings and protective outcomes.
- A repeatable disposable demonstration reaches the agreed outcome from the approved Studio version using the simulated clock.

## Assumptions

- The parent slices supply merge admission, fixed split and targeting, group and service observations, and observed experiment end. This feature does not duplicate the pre-merge gate.
- The queue uses immutable admission order. A queued launch has a visible wait but does not request provider effects before it owns the area.
- A service guardrail uses the policy configured for that service. A launch preserves the approval of its own group rules rather than substituting newer files.
- A healthy final check does not end the experiment in this slice unless a person chooses safe disable. While treatment is exposed, protection continues.
