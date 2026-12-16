# Feature Specification: Artifact tags and flow history in the artifact list

**Feature Directory**: `specs/109-artifact-tags`

**Created**: 2026-12-15

**Status**: Implemented

**Input**: Epic [#20](https://github.com/alanleite/quatilo/issues/20), approved by the maintainer, relayed by the lead with these decisions (translated from Portuguese): "Tags only by flow and step definitions: a flow's initial tags when its run starts; apply and remove at the end of each step. Neither people nor AI apply tags. Normalized format: lowercase, no spaces, letters, digits, '-' and ':'. Define and document the maximum length. No tag registry. Removing exists. Each change is a fact in the fact log, such as `artifact.tags-changed`, included in the artifact's public activity API. The list returns the tags, the active flow and the finished flows, with filters by tag and by finished flow." The lead asked to choose the YAML keys and API field names following the existing patterns and explain the choice.

## Clarifications

Decided in this session under the lead's delegation, following existing patterns; none reopens a maintainer decision.

- Q: Maximum length? → A: 32 characters, the limit of a thinking id, with the same first-character rule: `^[a-z0-9][a-z0-9:-]{0,31}$`.
- Q: Does Studio normalize text such as `Hotfix` into `hotfix`? → A: No. The normal form is the only accepted form. A flow is a strict file refused whole on any problem, so a tag out of the format refuses the flow, as an invalid step id does; the list's `tag` filter answers 400 for one. A tag written in a flow is then exactly the tag the API returns.
- Q: YAML keys? → A: The flow's `tags: [..]`, beside `title` and `requires`, which also describe the flow as a whole. A step's `tags: { apply: [..], remove: [..] }`, an object of optional named lists like `skills: { start, revision }` and `code: { read, services }`. At least one of `apply` and `remove`; a tag both applied and removed by one step, or repeated in a list, refuses the flow.
- Q: Order of apply and remove? → A: Apply, then remove. Disjoint lists make the order unobservable.
- Q: Fact? → A: `artifact.tags-changed` v1, owned by Studio, with the artifact and the flow run in the envelope, actor the component `studio`, as `round.failed` is when Studio acts by itself; payload `flow`, `step` (absent at the run's start), `added`, `removed` and `tags`, the whole sorted set after the change. Studio records it only when the set changes. At the start it follows `flow-run.started`; at a step's end it follows `step.finished` and precedes the next step's facts or `flow-run.finished`.
- Q: API fields? → A: `tags` on the artifact (`GET /artifacts/{id}`, `GET /artifacts`) and on each summary of `GET /v1/artifacts`. The summary keeps `flowRun`, the current or latest flow run: an artifact has at most one flow run going and it is always the latest, so `flowRun` with `state: running` is the active one, and an added field would repeat it. The summary adds `finishedFlowRuns`, each `{ id, flow, finishedAt }` with the same `id` and `flow` shapes as `flowRun`, in finishing order. The filters are `tag` and `finishedFlow`, beside `flow` and `step`; each takes one value, like the others, and the cursor is bound to them.
- Q: Studio web app? → A: Minimal: the tags on the artifact header and on its row in the artifacts list, and a readable line for the activity event. No filter controls.
- Q: Example workspace? → A: `fix` declares `tags: [hotfix]`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Flows tag the artifact (Priority: P1)

A company declares tags in its flows so its app can tell a hotfix from a long-term plan.

**Acceptance Scenarios**:

1. **Given** a flow with `tags: [long-term-plan, draft]`, **When** a person starts it, **Then** the artifact carries `draft` and `long-term-plan`, and one `artifact.tags-changed` follows `flow-run.started`.
2. **Given** a step with `tags: { apply: [approved], remove: [draft] }`, **When** it finishes, **Then** the artifact carries `approved` and `long-term-plan`, and one `artifact.tags-changed` follows `step.finished`.
3. **Given** a flow or step whose tags leave the set as it was, or no tags, **Then** no tag fact is recorded.
4. **Given** a flow with a tag such as `Hotfix`, `long term` or 33 characters, a repeated tag, an empty `tags` object or a tag both applied and removed, **Then** Studio refuses the flow with the problem.
5. **Given** tag changes, **When** a client reads the artifact's activity, **Then** each appears as `artifact.tags-changed` with its flow run, flow, step, added, removed and tags, and no person.

### User Story 2 - The list says where each artifact has been (Priority: P1)

A client lists artifacts and filters them by tag and by a flow that finished on them.

**Acceptance Scenarios**:

1. **Given** an artifact where `plan` finished and `ship` runs, **When** a client lists artifacts, **Then** the summary carries its tags, `flowRun` for `ship` with `state: running`, and `finishedFlowRuns` with `plan` and when it finished.
2. **Given** that artifact, **Then** `tag=hotfix` and `finishedFlow=plan` list it, `flow=plan` does not, and `tag=draft` and `finishedFlow=ship` do not.
3. **Given** `tag=Hotfix`, a repeated `tag` or a malformed `finishedFlow`, **Then** the list answers 400; a cursor read with other tag or finished-flow filters answers 400.

### User Story 3 - The reference client and the example (Priority: P2)

1. **Given** an artifact with tags, **Then** the Studio web app shows them on the artifact's header and its list row, and nothing when it has none.
2. **Given** the example workspace, **When** a person starts `fix`, **Then** the artifact carries `hotfix`.

### Edge Cases

- A flow run started before this feature keeps a flow copy without tags and changes no tags.
- A step's removal of a tag the artifact lacks changes nothing.
- Archiving is unchanged: no tag change happens on an archived artifact, since no flow run moves there.

## Requirements *(mandatory)*

- **FR-001**: A flow MAY declare `tags`, a nonempty list of unique tags; a step MAY declare `tags` with optional nonempty `apply` and `remove` lists of unique tags, at least one present, with no tag in both.
- **FR-002**: A tag MUST match `^[a-z0-9][a-z0-9:-]{0,31}$`; Studio MUST refuse the whole flow otherwise. No registry exists.
- **FR-003**: Studio MUST apply a flow's tags when its run starts and a step's apply then remove lists when it finishes, from the run's copy of the flow, and MUST keep the artifact's tags as a sorted set.
- **FR-004**: Every change of the set MUST record `artifact.tags-changed` in the decision's transaction; an unchanged set records none. No API operation, person or round changes tags.
- **FR-005**: Artifact activity MUST include `artifact.tags-changed`.
- **FR-006**: The artifact reads and each list summary MUST return `tags`; each summary MUST return `finishedFlowRuns`; the versioned list MUST filter by `tag` and `finishedFlow`.
- **FR-007**: The OpenAPI document, the workspace contract, Product, Architecture and Status MUST describe both parts.
- **FR-008**: The example workspace MUST use a tag, and the Studio web app MUST show tags.

## Out of Scope *(mandatory)*

- People or AI changing tags, and any API that writes tags.
- A tag registry, descriptions or colors.
- Several values of one filter, or tag filters in the Studio web app's list.
- Tags on listeners, executions or the Orchestrator's behavior.

## Deployment Context *(mandatory)*

Studio with its PostgreSQL database on a company's installation, behind its authenticated API; the Studio web app as its reference client. An existing database applies the ordered migration before Studio starts.

## Critical Invariants *(mandatory)*

- Tags change only from flow definitions, deterministically, with a fact for each change.
- No API answer holds a content hash.
- Existing flows, list fields and cursors keep working.

## Success Criteria *(mandatory)*

- **SC-001**: Fast tests prove the format, the flow's validation, apply and remove, the facts and their order, the activity event, the list fields and filters, the cursor binding and the web app's rendering.
- **SC-002**: The StudioStore contract proves the tags and finished flow runs persist, list and filter alike on the fake and on PostgreSQL.
