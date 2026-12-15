# Feature Specification: The dashboard reads Studio's facts

**Feature Directory**: `specs/017-dashboard-studio-facts`

**Created**: 2026-12-08

**Status**: Implemented

**Input**: User description (translated from Portuguese and condensed): "On the staging dashboard, after approving a step, Studio's facts show poorly in the events table: `flow-run.finished`, `step.finished`, `version.approved` and `version.recorded` rows show a raw UUID in the Run column, '–' as machine, no attempt, an unstyled event name and the detail 'studio · person:alan', while the Runner's rows show a friendly name ('Frame bet 1'), the machine and coloured chips. Make the dashboard read Studio's facts as first class: say what happened in plain words taken from the fact (who: the person or Studio; what: approved or requested a revision of version N of step X of flow Y, version recorded, step finished, flow run started or finished, round failed); name the thing with the same friendly logic the runs use and tie a round's run to its step, so 'Frame bet 1' and the approval of that step read as one story; show the artifact as a short id, as the app does; style the chips by kind (people's reactions, versions, step and flow lifecycle) in the existing palette; filter by artifact and flow run; keep the payload on expand. Keep every guarantee of the dashboard. Add `translate="no"` to the page. If the facts lack something needed for a clear row, list it instead of guessing. Do not change Studio or the Runner."

## Clarifications

No questions: the input, `docs/architecture/studio.md` ("Facts Studio writes", "What a round sends and gets back") and the fact contracts in `packages/contracts/src/domain/types/studio-facts.ts` settle the behavior. What the facts lack is listed under "What Studio's facts do not say".

## User Scenarios & Testing *(mandatory)*

The person is whoever builds Quatilo and watches the development or staging database on the dashboard (`apps/dashboard`, a developer tool, documented in How we work).

### User Story 1 - A Studio fact reads as a sentence about the work (Priority: P1)

A person approves version 1 of the step "Frame the bet" of the flow "Idea". On the dashboard, the rows of that moment read: by "alan", "approved", "alan approved version 1 of Frame the bet in Idea, as product, engineering"; "step finished", "Frame the bet in Idea finished on version 1: its rule was met, every counted reaction an approval"; "flow run finished", "Idea finished". The Run column shows the round that wrote the version, "Frame bet 1", as a button that opens that run, and the artifact's short id, `4ce8dd28`; the version column shows `v1`.

**Independent Test**: Describe each kind of Studio fact with the pure domain from fixtures shaped as Studio writes them, and read the same facts back through the `DevDatabase` contract on the fake and on PostgreSQL.

**Acceptance Scenarios**:

1. **Given** a `version.approved` fact by a person, **When** the table shows it, **Then** it reads who approved which version of which step of which flow, with the roles, and "does not count" when `counts` is false.
2. **Given** a `version.revision-requested` fact, **Then** it reads "<person> requested a revision of version N of <step> in <flow>".
3. **Given** a `version.recorded` fact with a round, **Then** it reads "Studio recorded version N of <step> in <flow>, written by its round", with the counts of fields and files; with no round, "from the fields the flow declares", and "on <person>'s action" when its actor is a person.
4. **Given** a `step.finished`, `flow-run.started`, `flow-run.finished` or `round.failed` fact, **Then** it reads what happened, with the flow's name and version on a start, and the attempts and the first problem of a failed round.
5. **Given** a fact about version N of a step whose round's work item is on the board, **Then** the Run column shows that run's friendly name and opens it; **Given** no such item, such as a form step, **Then** it shows the step's name.
6. **Given** a Studio fact, **Then** its chip is coloured by kind: an approval as done, a revision request as retried, a version as info, a step or flow lifecycle as an ending, a failed round as failed.

### User Story 2 - Filter by artifact or flow run (Priority: P2)

A person picks an artifact or a flow run in the filters, each listed with a readable label, and the timeline and the events table keep only what belongs to it, Studio's facts included.

**Independent Test**: Domain tests of the filter on runs and facts, and of the options' labels.

**Acceptance Scenarios**:

1. **Given** a flow run filter, **When** the table shows facts, **Then** it keeps the Studio facts of that flow run and the Runner facts of its runs, and hides the rest.
2. **Given** an artifact filter, **Then** it keeps runs and facts of that artifact.
3. **Given** a state, Runner or skill filter, **Then** a Studio fact with no run on the board is hidden, and one tied to a round follows that run.
4. **Given** a search, **Then** it also finds a Studio fact by its sentence, its flow run or its artifact.

### Edge Cases

- A flow name that left the newest facts and items: the flow's id as a label ("Idea" from `idea`), else "flow run" and its short id.
- A step with no round on the board: the step's id as a label ("Register" from `register`).
- A `round.failed` names no version number: it is tied to the newest work item of that flow run and step enqueued before it.
- A fact whose payload has an unexpected shape: the row falls back to today's generic detail, never a crash.
- A snapshot with a secret: masked before it leaves the server, as every payload.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A pure domain function MUST describe each Studio fact type of `docs/architecture/studio.md` ("Facts Studio writes") from the fact and the board: who, a chip label, a kind, a sentence, the subject's name, the version number and the run of the round it is tied to.
- **FR-002**: Names MUST come from the data, by the friendly-name rules of the runs: the flow's name from `flow-run.started` or from a round's request, the step's name from a round's request, else their ids as labels.
- **FR-003**: A fact about version N of step S in flow run F MUST be tied to the newest work item of F whose request names step S and version N.
- **FR-004**: The events table MUST show, for a Studio fact, the run or the subject's name, the person or "Studio" in the column that shows the machine, the chip by kind, the version, the artifact's short id (its first 8 characters, as the Studio web app) and the sentence; a row still opens its payload.
- **FR-005**: The filters MUST offer the artifacts and flow runs of the board's runs and facts, with readable labels, and filter runs and facts by them.
- **FR-006**: The page MUST be marked as not to be translated (`translate="no"` and `notranslate`).
- **FR-007**: The dashboard MUST keep every guarantee in `apps/dashboard/AGENTS.md`: read only, live with heartbeat and reconnect, a missing table as a problem, masked secrets, English interface.

## Out of Scope *(mandatory)*

- Any change to Studio, the Runner, the fact contracts or the schema. What the facts lack is listed below for a later spec.
- New tables, reads or columns in the `DevDatabase` port: everything comes from the facts and items the board already reads.

## Deployment Context *(mandatory)*

A developer tool on the maintainer's machine or LAN, read only, with no login, never on the internet; one dashboard per database.

## Critical Invariants *(mandatory)*

- The dashboard never writes.
- Every payload is masked before it leaves the server.
- A board that cannot be read shows a problem, never a crash.

## What Studio's facts do not say

Listed instead of guessed; the dashboard shows only what is there:

1. `step.finished` does not name the rule that was met (minimum and roles) nor which reactions counted; the row says the rule was met with every counted reaction an approval, as the fact's definition says, and nothing more.
2. No Studio fact carries a step's name, and only `flow-run.started` carries the flow's name; `flow-run.finished` names the flow by id. Names come from a round's request on the board or from the id.
3. `version.recorded` names its round by an id that no work item carries, and `round.failed` names no version number: the tie to a run goes through the flow run, step and version that the round's request names.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Each Studio fact type has a domain test of its sentence, chip and tie.
- **SC-002**: The `DevDatabase` contract reads Studio facts, validated against `@quatilo/contracts`, back on the fake and on PostgreSQL, and describes them.
- **SC-003**: Screenshots of the events table with Studio facts, from the disposable browsers, reviewed.
- **SC-004**: `bun run check` passes.
