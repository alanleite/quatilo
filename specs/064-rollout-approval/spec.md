# Feature Specification: Approved rollout before merge

**Feature Directory**: `specs/064-rollout-approval`

**Created**: 2026-12-14

**Status**: Implemented; clarified by the lead

**Input**: Implement the approved spec and launch-definition boundary and pre-merge existence checks on top of spec 059. The launch controller comes in the following stacked slice.

## Clarifications

### Session 2026-12-14

- Q: What happens when a merge occurs outside the Orchestrator without prior resource-check evidence? → A: Never start an automatic launch; retain a pending execution with its reason visible in Studio. The company's code-host rules are responsible for preventing manual merges.
- Q: How does Quatilo call a person when evidence is missing or a merge needs attention? → A: Record a pending person request with its reason in Studio, visible on the artifact or launch and in the needs-me filter to people holding the relevant role. No external notification is required.

## User Scenarios & Testing

### User Story 1 - Approve the spec and launch definition together (Priority: P1)

A product person and an engineer approve a change with the exact launch definition the implementation will use.

**Why this priority**: No code should proceed with launch rules that people did not approve.

**Independent Test**: Produce, revise and approve spec versions and inspect the files and hashes handed to an execution.

**Acceptance Scenarios**:

1. **Given** a launch-enabled spec round, **When** it produces a version, **Then** the same version contains both `spec.md` and `rollout.json`, available for people to inspect before approval.
2. **Given** a revision, **When** the new version is approved, **Then** only its exact files and their hashes are approved; missing or mismatched files cannot authorize launch-enabled work.
3. **Given** an existing execution without launch selected, **When** it runs, **Then** it continues without a rollout definition.

### User Story 2 - Verify named resources before merge (Priority: P1)

An engineer knows that a launch-enabled change cannot merge when the approved flag or a required metric cannot be confirmed.

**Why this priority**: Missing launch controls must be caught before code is merged.

**Independent Test**: Run the merge watcher with simulated plugins and controlled pull requests, then inspect the calls and outcomes.

**Acceptance Scenarios**:

1. **Given** an approved definition, **When** the merge watcher is about to merge, **Then** it asks the configured providers whether every named flag and required metric exists, for the correct service and environment.
2. **Given** a missing, unknown, invalid, stale or unavailable answer, **When** the check runs, **Then** no pull request is merged and the reason remains visible.
3. **Given** a valid check, **When** the approved definition or execution becomes stale before the merge decision, **Then** the stale result cannot authorize a merge.
4. **Given** several pull requests, **When** a later pull request is about to merge, **Then** the approved definition and resource existence are checked again; a lost merge response is reconciled before retry.
5. **Given** a launch-enabled execution that completes all merges, **When** it finishes, **Then** its approved rollout identity remains available for a later launch controller; this slice starts no launch.
6. **Given** a pull request merged outside the Orchestrator without prior evidence of its resource check, **When** the watcher observes it, **Then** the execution remains pending with its reason visible in Studio and no automatic launch starts.

### Edge Cases

- One required file is absent, corrupt, malformed, has the wrong hash or belongs to another version.
- An approval is stale, incomplete or changes while a plugin is being consulted.
- The resource is absent, the provider is missing, times out, returns unknown, stale, invalid or another resource.
- The workspace or provider configuration changes during a check, or a run is restarted.
- A pull request is already merged, a merge is partial, or its response is lost.
- A rollout names several metrics, repeats a resource or names more than one service.

## Requirements

### Functional Requirements

- **FR-001**: A workspace explicitly selects launch behavior for an execution; executions without selection remain compatible and need no rollout definition.
- **FR-002**: For launch-enabled work, the spec round and revision MUST produce `spec.md` and `rollout.json` in the same version. Studio MUST refuse approval when either file is absent or the rollout definition is invalid.
- **FR-003**: The rollout definition MUST declare its launch area, service and environment, flag, experiment split and treatment, product metric, protection metrics and direction/absolute limits, minimum window, scheduled checks, minimum samples, anomaly rules, decision criteria and irreversible effects with responsible people or roles.
- **FR-004**: Studio MUST tie the person's approval to the exact immutable version and both file hashes; revision or file mismatch MUST require valid approval of the new version.
- **FR-005**: The Orchestrator MUST carry the approved version and frozen file hashes through the launch-enabled execution and check them before dispatch and before merge; absent, stale, mismatched, corrupt or unapproved files MUST block it.
- **FR-006**: Before each merge attempt, the Orchestrator MUST ask the selected flags and metrics capabilities whether every flag and metric named by the approved definition exists for its declared identity; only fresh, valid `present` answers permit merge.
- **FR-007**: Provider failure, missing configuration, timeout, absent, unknown, stale or invalid answers MUST block merge and create a pending person request visible with its reason to people holding the relevant role; a new valid check clears it. None counts as success.
- **FR-008**: A check result MUST be bound to the run revision, approved rollout hashes and relevant provider configuration so that a stale observation cannot authorize an effect after any of them changes.
- **FR-009**: Existing safe merge behavior MUST remain: observe and reconcile unknown merge effects before retry, preserve partial merge records, and recheck approvals and resources before each subsequent merge.
- **FR-010**: Completion after all required merges MUST retain the frozen approved rollout identity, record the merge outcome and atomically record one durable launch-admission intent keyed by execution run ID so a later controller can consume it idempotently; no launch or deploy effect starts in this slice.
- **FR-011**: All examples, simulated providers, tests and the isolated demonstration use no real vendor; no real GitHub, Quatilo Prod or a pilot company's installation is accessed by tests.
- **FR-012**: The pre-merge guarantee applies to merges the Orchestrator performs. An externally merged pull request without prior resource-check evidence MUST leave a pending person request with its reason visible on the artifact and in Studio's needs-me filter to people holding the relevant role, and never start an automatic launch. A call to a person is that request; no external notification is required. The company is responsible for preventing manual merges through code-host rules.

### Key Entities

- **Approved spec version**: immutable version and its `spec.md` and `rollout.json` content identities, approved by people.
- **Rollout definition**: structured approved launch area, service, flag, experiment, metrics, limits, timing, evidence and decision criteria.
- **Pre-merge resource observation**: provider response for a named metric or flag and identity at a time, with the run and approved definition to which it applies.

## Out of Scope

- Starting, scheduling or running a launch; queues, protections, human launch decisions, Studio launch screen and the isolated timed launch demonstration belong to the next slice.
- Final product-metric A/B comparison belongs to its separate delivery.
- Real providers and real production deployment.

## Deployment Context

The company operates Studio and the Orchestrator in its own Quatilo environment with trusted selected plugins. People approve through Studio; tests use only disposable, isolated local dependencies and simulated providers.

## Critical Invariants

- **CI-001**: A launch-enabled execution never dispatches or merges with missing, unapproved, stale or mismatched spec and rollout files (FR-002, FR-004, FR-005).
- **CI-002**: No merge is authorized by absent, unknown, stale, invalid or wrong-resource evidence, or by evidence for a different run or approved rollout (FR-006, FR-007, FR-008).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Deterministic tests demonstrate approval and revision of paired files and rejection of missing, invalid and stale content.
- **SC-002**: Tests verify every named flag and metric is queried before each merge and negative provider outcomes block it.
- **SC-003**: Tests cover multiple pull requests, concurrent changes, lost merge answers, restart and legacy non-launch executions.
- **SC-004**: No test contacts a real provider, GitHub, Quatilo Prod or a pilot company's installation; the later controller can recover the frozen identity from completed execution records.
- **SC-005**: A test observes an external merge without prior check evidence and proves that Studio shows the pending reason and no launch begins.

## Assumptions

- Existing provider operations from spec 059 answer existence without making a change.
- The launch controller and actual launch are explicitly disabled until the following slice.
- Rollout requests share the artifact's pending view and filters with Resolvido. Resolvido's manual resolution applies to partial or unknown merges. An external merge without prior evidence has its own rollout request, which does not time out or permit another execution.
