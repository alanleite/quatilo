# Research: Approved rollout before merge

## Paired approval and execution selection

**Decision**: A flow step explicitly opts in to the rollout files and its `step.finished` fact records that the frozen step required them. An execution separately names the flow and step supplying its definition. The Orchestrator accepts exactly one matching finished, human-approved version with that marker and the required files.

**Rationale**: Studio reads flows, while the Orchestrator reads executions and their facts. `step.finished` already carries the approved files and hashes. An explicit optional marker binds the approval to the frozen flow rather than an edited workspace file; missing markers on old facts are not silently interpreted as launch-enabled.

**Alternatives considered**: Infer opt-in from a file name, or read a live flow from the Orchestrator. Rejected: incidental files would change behavior, and live configuration could reinterpret an old approval.

## Document and evidence

**Decision**: Use one versioned, strict shared document for the launch definition. It declares one service and environment, one flag, two groups, a product metric, protection metrics, schedules, evidence rules and irreversible effects. Exact fields and constraints are in [the contract](contracts/rollout.md).

**Rationale**: Both Studio and the Orchestrator must validate the same bytes. The provider operations from spec 059 already use one flag and environment, or one metric, service and environment, and a fixed two-group split. Confirmed `absent` is a valid provider reply but is not permission to merge.

**Alternatives considered**: Reuse the old launch simulation's policy or accept arbitrary JSON. Rejected: the former does not express the approved design, and the latter cannot identify the resources or evidence to verify.

**Market references**: [Spec 059's research](../059-real-launch/research.md#assignment-and-targeting) records the checked GrowthBook and LaunchDarkly references for stable split and targeting, and its [evidence section](../059-real-launch/research.md#evidence) records the sample and minimum-duration reference. The strict JSON representation, per-rule evidence and absolute difference are Quatilo's contract, not a claim about either vendor's API.

## Fresh checks and effects

**Decision**: Observe providers outside transactions, no more than 60 seconds before the merge decision. For each attempt, bind the result to the current run revision, frozen files, target PR and head, and the active plugin-host configuration generation. Revalidate age and identity under lock immediately before recording the merge intent. A restart or relevant configuration change invalidates the observation and requires a new one.

**Rationale**: The existing host verifies identity and age when it receives each response, but an answer can age or the run can change before the decision. The registry and secret values are currently loaded at host startup. A generation is non-secret and ephemeral; do not store secret values or unsalted hashes of them in facts. The adapter must detect a changed registry or relevant inputs instead of presenting an old answer as current. A changed configuration requires restarting the host before it can authorize another merge.

**Alternatives considered**: Hold the run lock while waiting for external plugins, or check only once for all PRs. Rejected: long external I/O would serialize the run and evidence could be stale by a later merge.

**Limit**: No transaction spans Studio facts, provider resources and the code host. A resource or external configuration can change after the last check and before the code host applies the merge. The code host's expected-head check prevents a different PR head, not a provider-side change. Document this limit and test the races the system can observe; do not claim a stronger guarantee.

## External and uncertain merges

**Decision**: Persist a successful pre-merge check together with the exact PR, head and transition to `merging`, before asking the host. Reconcile a lost response by reading that PR first. An already-merged PR without this evidence remains pending with a safe reason in Studio and cannot complete or start a launch.

**Rationale**: An external merge cannot be prevented by the Orchestrator, and the current watcher can finish when it discovers one. Checks made after that merge are not evidence that a pre-merge check occurred. PRs known from the execution's Runner work must be considered even if merged before the first watcher pass; ambiguous discovery is unknown, never silently ignored.

**Alternatives considered**: Check after observing an external merge, or treat all already-merged PRs as this execution's success. Rejected: neither proves a check before the external effect. Code-host branch permissions are the company's responsibility.

## Scope and compatibility

**Decision**: Record one durable launch-admission intent only after every PR has merged with prior checked evidence, in the same transaction as execution completion. Its idempotency key is the execution run ID. Keep the controller and all provider effects for the next slice; no `launch.started`, provider action or deployment is emitted.

**Rationale**: Spec 059's delivery plan puts idempotent admission in this slice, but a partial controller must not launch. A durable intent implements that boundary without pretending that a launch has started; the later slice must consume it idempotently and replay safely.

**Alternatives considered**: Connect the existing immediate launch simulation, or create a partial launch. Rejected: neither implements the approved durable lifecycle.
