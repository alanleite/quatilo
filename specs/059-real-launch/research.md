# Research: Launch capability evidence

## Existing provider boundary

**Decision**: Extend the existing capability contracts and host checks instead of treating operation observation as resource existence.

**Rationale**: Before this slice, `packages/contracts/src/domain/capabilities.ts` offered flags `set`/`observe` and metrics `observe`; flag observation requires an operation ID and does not establish whether a named flag exists. The added `exists` operations consult explicit simulated inventories. A missing flag inventory is unknown; a missing or invalid metric inventory is unavailable. Neither establishes existence from a successful write.

**Alternatives considered**: Infer existence from an arbitrary observation or a successful write. Rejected: neither proves the resource was already declared and a write can have effects.

## Assignment and targeting

**Decision**: Extend simulated experiment configuration and flag targeting with the approved split, experiment, treatment variant and flag; verify the response matches.

**Rationale**: The legacy path in `apps/orchestrator/src/domain/experiment-simulation.ts` hashes uniformly across variant count and the legacy flag contract describes only a percentage. Independent percentages do not establish the same subjects. The new split path saves two allocations and deterministically buckets experiment and subject; the target operation records the experiment and variant. These simulations do not evaluate targeting in an application.

**Alternatives considered**: Assume a flag percentage matches the experiment. Rejected: the contracts do not guarantee it.

**Market references, checked 2026-12-14**: [GrowthBook's experiment documentation](https://docs.growthbook.io/experiments.md) describes deterministic assignment using an experiment seed and subject identifier and feature-flag experiment rules. [LaunchDarkly's traffic-assignment documentation](https://launchdarkly.com/docs/home/experimentation/traffic-assignment.md) describes seeded deterministic assignment and tying experiment buckets to the flag's targeting rule. The simulation follows the shared principles, not either vendor's exact hashing algorithm or wire API. A fixed configuration avoids reassignment while it runs; neither source proves the behavior of Quatilo's app-side evaluation, which this slice does not implement.

The lead confirmed that the split is fixed until an experiment ends, that end is a reconcilable simulated effect, and a new configuration is allowed only after confirmed end. LaunchDarkly's linked traffic-assignment page describes experiment iteration starts and stops, and GrowthBook's linked page notes assignment stability while the experiment settings stay unchanged.

## Evidence

**Decision**: Add group identity, sample and anomaly evidence to metrics observations, validate identity and freshness in the host, and preserve zero as a finite value.

**Rationale**: Legacy observations match metric, service, environment and time window. The enriched path additionally matches experiment and variant when supplied; the host validates identity, freshness, minimum sample and every named anomaly rule in `apps/orchestrator/src/domain/capability-plugins.ts`. The scenario supplies evidence rather than computing sample sizes or detecting anomalies.

**Alternatives considered**: Infer group from metric name or substitute zero for missing data. Rejected: neither proves the source or evidence.

**Market reference, checked 2026-12-14**: [GrowthBook's experiment guidance](https://docs.growthbook.io/experiments.md) discusses sample size and minimum duration. It does not prescribe Quatilo's fail-closed per-rule anomaly representation: that is the simplest explicit contract chosen to implement the approved requirement, not a claim about a vendor API.

## Compatibility and staging

**Decision**: Preserve existing v1 simulation calls and stored data while introducing explicitly distinguishable enriched requests and responses; old responses must never satisfy an enriched request.

**Rationale**: Current envelopes are strict v1, existing simulations and on-disk state are already used, and the project has not published frozen contract versions. Extend additively with operation-specific schemas and fail closed when an enriched response is incomplete.

**Alternatives considered**: Change every existing request in place, breaking old callers; accept absent enriched fields as defaults, falsely accepting unknown evidence. Both rejected.

## PR sequencing

**Decision**: Land provider evidence as the first stacked slice, then approval/admission and durable controller/UI, with the end-to-end demonstration only after the controller is wired.

**Rationale**: The current immediate staged simulation is not the approved controller. A partial controller must not launch a change; the provider contract slice is separately testable without exposing it.

**Alternatives considered**: One full PR. Rejected for review size and concurrency risk. Claim the existing direct `runLaunch` test is end-to-end. Rejected: it inserts approval facts directly and does not run `orchestrator serve`.
