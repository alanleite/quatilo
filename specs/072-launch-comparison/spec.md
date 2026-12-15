# Feature Specification: Launch A/B comparison and decision

**Feature Directory**: `specs/072-launch-comparison`

**Status**: Implemented

**Input**: Complete the separate product-metric comparison slice described in [spec 059](../059-real-launch/spec.md), above the [durable launch controller](../071-durable-launch/spec.md). Implement the approved [production lifecycle](../../docs/architecture/orchestrator.md#production) using simulated providers.

## User Scenarios & Testing

### User Story 1 - Read the result of an approved launch (Priority: P1)

A contributor sees how the approved product metric performed in the control and treatment groups over the same completed launch window. The view includes the experiment, window, sample counts, approved decision criteria, and the signed difference in metric units. It distinguishes usable evidence from missing or invalid evidence without declaring a winner.

**Independent Test**: Advance the clock through a healthy fixed-split launch; supply matching values, a zero baseline, insufficient samples, an anomaly, and mismatched evidence in separate runs.

1. Before the minimum window and its protection check complete, no product comparison authorizes a promotion.
2. With matching, fresh evidence for both groups, Studio shows A and B side by side and the difference. A finite zero is shown as a value. The split stays fixed and protection continues while the person decides.
3. Missing, stale, invalid or mismatched evidence holds the launch and gives a reason and allowed actions. A recheck cannot bypass validity, sample or anomaly rules. A healthy new result can open a new decision.

### User Story 2 - Decide whether to promote or disable (Priority: P1)

A person with a current restart role for the admitting execution can answer the current request in Studio. They use the observed results and approved criteria, and record why they chose to promote. A person can disable treatment even when product evidence is unusable.

**Independent Test**: Submit one current promotion, a decision for a replaced request, an unauthorized promotion, and a disable while comparison evidence is missing.

1. With valid comparison and protection, an authorized person may request promotion or disable. Others can see the results but cannot make the decision.
2. A replaced request, a current protection hold, or an unauthorized caller cannot promote. The Orchestrator rechecks the accepted request against the current launch state before making a provider request. There is no automatic statistical decision.
3. A valid promotion reaches the approved treatment at full exposure outside the holdout, confirms the effect, ends and confirms the experiment, and only then releases the launch's area and provider claims. This slice demonstrates a launch without a configured holdout.
4. Uncertain effects survive restarts and are observed before reissue or release. If protection intervenes while promotion is unsettled, the Orchestrator reconciles the promotion before flag-off so a late promotion cannot undo it. A service-wide breach alone does not disable flags or experiments.
5. While full exposure is being reconciled or the experiment end is unconfirmed, Studio shows the unfinished decision. The service-wide check continues. An unresolved protection result keeps ownership and requests a person; a protective alert does not wait for the provider outcome.

### Edge Cases

- Comparison read interrupted at the minimum-window boundary or repeated after restart.
- A valid result while protection has newer invalid or breaching evidence; a decision submitted against a superseded result.
- A zero or negative metric value; an unmatched, insufficient, or anomalous group result.
- Promotion accepted before a later protection check, or promotion applied but its answer lost.

## Requirements

### Functional Requirements

- **FR-001**: The Orchestrator MUST obtain product results for the exact approved experiment, service, environment, metric and minimum window, using both approved groups. The result MUST meet the approved sample and anomaly rules and ordinary freshness requirements.
- **FR-002**: The Orchestrator MUST persist the comparison and its evidence status. Studio MUST expose the comparison and criteria as part of the launch, with unavailable evidence visible. An incomplete comparison MUST NOT authorize promotion.
- **FR-003**: A launch MUST keep its fixed split and continue scheduled protection until a person decides. A healthy comparison alone does not change exposure. A later hold or breach invalidates promotion eligibility. Safe disable remains available when the launch is held for comparison.
- **FR-004**: Studio MUST offer promotion only for the current eligible request and only to authorized people. It MUST record the person, decision and rationale. The Orchestrator MUST verify the request, action, eligibility and configured restart role, and obtain fresh evidence that the comparison still matches the reviewed result before issuing promotion. Replaced results require a new decision; obsolete, duplicate or unauthorized requests cannot promote.
- **FR-005**: Promotion MUST use a durable, confirmed effect for the approved flag and a separately confirmed experiment end before releasing the area and resources. Protection MUST still be able to supersede a pending promotion without releasing an unsettled effect. Neither decision may revert the deployed service.
- **FR-006**: The demonstration MUST use the real Studio and Orchestrator with disposable storage, simulated providers and controlled time, including restart, missing data and late provider completion.

### Key Entities

- **Comparison**: Both groups' product readings, sample counts and evidence status for the same approved window, and their signed difference when usable.
- **Promotion**: A person's decision to show treatment at full exposure, with a durable requested and observed flag effect and experiment end.

## Out of Scope

- Creating or managing holdouts, exclusive layers, gradual ramps, confidence intervals, automated decisions, or statistical engines.
- Real vendor rollout or deployment reversal; new statistical or exposure assignment mechanisms.
- Deferred follow-ups from earlier delivery slices.

## Deployment Context

Quatilo runs in the company's infrastructure. This delivery is verified with disposable components and simulated providers, without changes to Quatilo Prod, a pilot company's installation or any real provider. The deployment artifact remains in place.

## Critical Invariants

- **CI-001**: Invalid or stale comparison evidence, stale decisions and protection holds cannot promote treatment (FR-001–FR-004).
- **CI-002**: A late or unknown promotion cannot release ownership or undo a newer protective decision (FR-005).

## Success Criteria

### Measurable Outcomes

- A disposable launch at fixed split displays A, B, samples and criteria, and only a current authorized decision can change exposure.
- Invalid results and protection faults are visible, and produce no promotion at any phase of the demonstrated launch.
- Across a restart after a lost effect answer, provider observations confirm the same action before release, and a subsequent launch cannot claim those resources prematurely.

## Assumptions

- The comparison uses the initial minimum-length window, anchored at confirmed exposure; a later read of that same window may reconcile late results. Protection keeps reading its own scheduled windows.
- The authorized person judges the approved criteria. Quatilo reports the data and absolute difference, and does not evaluate the criteria text or infer significance.
