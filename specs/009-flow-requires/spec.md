# Feature Specification: A flow requires other flows

**Feature Directory**: `specs/009-flow-requires`

**Created**: 2026-12-08

**Status**: Implemented

**Input**: User description (translated from Portuguese and condensed): "Spec 009 of Quatilo: a flow can depend on other flows. Testing on staging, the maintainer started a new `change` flow and it began running a skill at once, with nothing written, on a new blank artifact. A change must start on an existing artifact that already holds something. The artifact should show which flows already ran and finished on it; a change only starts on an artifact where an `idea` flow finished. One flow depends on another, by the flow's id. Design: a flow may declare the flows it requires by id (such as `requires: [idea]` in `change.yaml`). Studio starts a flow run only on an artifact where every required flow has a finished flow run; a flow with requirements never starts on a new artifact; a flow without requirements starts on a new or an existing artifact as today. An artifact exposes which flows ran on it and their state, derived from its flow runs. When a flow loads, a required id that no flow of the workspace has refuses the flow, and so does a cycle. Starting a run that does not meet its requirements is refused with a clear error; reading flows and artifacts gives the web app what it needs to offer only what can start: for an artifact, the flows that can start on it now and why the others cannot; for a flow, whether it needs an existing artifact. Web app: 'Start a flow on a new artifact' lists only flows without requirements; on an artifact, the flows that can start there; a flow that cannot start says which flow must finish first. Example workspace: `change` requires `idea`. Decide and list: the YAML key's name; whether any finished run of the required flow's id counts whatever the version of its copy (assume yes); whether the same flow may run again on an artifact (keep today's behaviour)."

## Clarifications

### Session 2026-12-08

Run in delegated mode. The input above settles the design, and docs/architecture/studio.md, docs/product/workspace.md, specs/007-studio and specs/008-studio-web settle the rest: the flow's strict validation, the API's refusals and bodies, and the web app's screens. The maintainer answered two points while the spec was written:

- Q: Does one finished flow run of a required flow, whatever the version of its copy, meet the requirement? → A: Yes, one finished run is enough.
- Q: May the same flow run again on an artifact where it already ran? → A: No, for now. Once a flow has a flow run on an artifact, running or finished, Studio refuses to start it there again with a clear error, and the web app does not offer it. Running a flow again, which would replace its final result, and labels on an artifact describing what happened to it are for later, listed in Status. A flow run is only ever going or finished, so no failed or abandoned flow run exists to allow a new run after.

The maintainer's example of why a flow requires another: the flow that plans the implementation requires the flow that specifies the product change. The other choices this spec makes where the docs are silent are listed under Assumptions, each as a default the maintainer can change in review.

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script. Quatilo development specs do not require production metrics.

The people are the roles of docs/product/people.md: **harness engineers**, who write a company's flows in its workspace; **contributors** and **approvers**, who start flows and work on them through the Studio web app or any client of the API. Every behavior belongs to **Studio** (docs/product/components.md), except the screens, which belong to the **Studio web app**, a client of Studio's API that decides nothing Studio decides.

### User Story 1 - A flow starts only where the flows it requires finished (Priority: P1)

A harness engineer declares in the `change` flow that it requires `idea`. A person who tries to start `change` on a new artifact is refused: it needs an artifact where `idea` finished. On an artifact whose `idea` flow run is still going, or that has none, it is refused too, naming `idea`. Once an `idea` flow run finished on an artifact, `change` starts there. A flow runs at most once on an artifact: starting `idea` or `change` again where it already ran is refused.

**Why this priority**: A flow that builds on earlier work started on a blank artifact runs its skill with nothing to read, as the maintainer saw on staging; Studio must refuse it, whatever client asks.

**Independent Test**: Through Studio's operations with in-memory ports, and through the API against the development database, start a flow with a requirement on a new artifact, on an artifact without the required flow, on one where it is going and on one where it finished, and check each answer and that nothing was recorded for a refusal.

**Acceptance Scenarios**:

1. **Given** `change` requires `idea`, **When** a person starts `change` without naming an artifact, **Then** Studio refuses it with the code `requirements-unmet`, a message that it cannot start on a new artifact, and `idea` among the problems, and records no artifact, flow run or fact.
2. **Given** an artifact with no `idea` flow run, **When** a person starts `change` on it, **Then** Studio refuses it with `requirements-unmet`, naming `idea`.
3. **Given** an artifact whose only `idea` flow run has not finished, **When** a person starts `change` on it, **Then** Studio refuses it with `flow-run-going`, since a flow run is going; **Given** that flow run finished, **When** they start `change`, **Then** it starts.
4. **Given** an artifact where `idea` finished, **When** a person starts `change` on it, **Then** the flow run starts as any other.
5. **Given** a flow with no requirement, **When** a person starts it on a new artifact or on an existing one with no flow run going, **Then** it starts as before.
6. **Given** a flow that requires two flows and an artifact where only one of them finished, **When** a person starts it, **Then** Studio refuses it naming only the one missing.
7. **Given** an artifact where `idea` finished, **When** a person starts `idea` on it again, **Then** Studio refuses it with `flow-already-ran` and records nothing; **Given** an artifact where `change` is going or finished, **When** they start `change` again, **Then** it is refused the same way, or with `flow-run-going` while it is going.

---

### User Story 2 - Studio refuses a flow whose requirements cannot hold (Priority: P1)

A harness engineer writes `requires` in a flow file. When Studio loads the flows, a required id that no valid flow of the workspace has refuses the flow, with a problem naming the id; so does a cycle, such as `a` requiring `b` and `b` requiring `a`, or a flow requiring itself; every flow on the cycle is refused. A flow that requires a refused flow is refused too, so no flow can wait on one that can never start.

**Why this priority**: Flows are validated strictly and refused whole (docs/architecture/studio.md, "The flow a run uses"); a requirement that can never be met would leave a flow that never starts with no word of why.

**Independent Test**: Load sets of flow files with an unknown required id, a self-requirement, a two-flow and a three-flow cycle, a repeated id in `requires`, a requirement on a refused flow, and valid chains, and check which flows load and each refused file's problems.

**Acceptance Scenarios**:

1. **Given** a flow that requires `missing`, which no flow file of the workspace has, **When** the flows load, **Then** that flow is refused with a problem naming `missing`, and the other flows load.
2. **Given** `a` requires `b` and `b` requires `a`, **When** the flows load, **Then** both are refused with a problem naming the cycle.
3. **Given** a flow that requires itself, **When** the flows load, **Then** it is refused for the cycle.
4. **Given** a flow that requires `idea` and an invalid `idea.yaml`, **When** the flows load, **Then** both are refused, the first with a problem saying `idea` is not a valid flow.
5. **Given** `requires: [idea, idea]`, **When** the flows load, **Then** the flow is refused for the repeated id.
6. **Given** `c` requires `b` and `b` requires `a`, all valid, **When** the flows load, **Then** all three load.

---

### User Story 3 - Clients learn what can start where (Priority: P1)

A client reads the flows and learns, for each, which flows it requires, so it knows a flow with requirements needs an existing artifact. Reading an artifact gives the flows that ran on it, each with whether one of its runs finished, and every valid flow of the workspace with whether it can start on that artifact now and, when it cannot, why: a flow run going, or the required flows that have not finished there.

**Why this priority**: The web app and a company's own app must offer only what Studio would accept, without repeating Studio's rule in their code.

**Independent Test**: Read the flows and an artifact through the API in each state (no flow run, one going, `idea` finished) and check `requires`, the artifact's flows and the startable list against the start operation's answer for each flow.

**Acceptance Scenarios**:

1. **Given** the example workspace, **When** a client reads the flows, **Then** `change` has `requires: ["idea"]` and `idea` has `requires: []`.
2. **Given** an artifact where `idea` finished, **When** a client reads it, **Then** its flows list `idea` as finished, `change` can start on it, and `idea` cannot, with the reason `flow-already-ran`.
3. **Given** an artifact whose `idea` flow run is going, **When** a client reads it, **Then** its flows list `idea` as not finished, and no flow can start, each with the reason `flow-run-going`.
4. **Given** an artifact where only a flow other than `idea` finished, **When** a client reads it, **Then** `change` cannot start, with the reason `requirements-unmet` and `idea` as the missing flow.
5. **Given** any artifact and any flow, **When** a client reads the artifact and then starts the flow on it with nothing changed in between, **Then** the start succeeds exactly when the artifact said the flow can start.

---

### User Story 4 - The web app offers only what can start (Priority: P2)

On the artifacts list, "Start a flow on a new artifact" lists only the flows without requirements. Each artifact shows the flows that finished on it. On an artifact, "Start a flow on this artifact" offers the flows that can start there; a flow that cannot start is shown without a way to start it and says which flows must finish first, that it already ran there, or that a flow run is going.

**Why this priority**: The maintainer tests Quatilo through the web app; it must stop offering a change on a blank artifact.

**Independent Test**: Render the artifacts list and an artifact page from recorded responses in each state, and walk the example flows through the app in the disposable browsers against a real Studio: start `idea`, see `change` not offered on a new artifact and blocked on the artifact until `idea` finishes, then start it there.

**Acceptance Scenarios**:

1. **Given** the example workspace, **When** the artifacts list opens, **Then** starting a flow on a new artifact offers `idea` and not `change`, and says flows with requirements start on an artifact.
2. **Given** an artifact where `idea` finished, **When** it opens, **Then** it shows `idea` as finished, starting offers `change`, and `idea` is shown as already run on the artifact.
3. **Given** an artifact where no `idea` finished and no flow run is going, **When** it opens, **Then** `change` is shown as not startable, saying `Idea` must finish first, and only flows that can start are selectable.
4. **Given** an artifact with a flow run going, **When** it opens, **Then** no flow can be started and it says a flow run is going.
5. **Given** an artifact row in the list, **When** a flow finished on that artifact, **Then** the row shows that flow's name as finished.

---

### User Story 5 - The example workspace chains its flows (Priority: P3)

The example workspace's `change` flow requires `idea`, and the docs show `requires` in the flow example and explain it.

**Why this priority**: The example workspace is what `quatilo up` runs for the maintainer and what a company copies.

**Independent Test**: The example-workspace test loads the example flows and checks `change` requires `idea` and every flow loads.

**Acceptance Scenarios**:

1. **Given** `examples/workspace`, **When** its flows load, **Then** both load and `change` requires `idea`.

### Edge Cases

- A flow run of the required flow finished on the artifact earlier, and later runs of it are going or finished: any finished run satisfies the requirement.
- The required flow's file changed version since its run finished: the finished run still counts; the requirement names a flow id, not a version.
- The required flow's file was removed after it finished on an artifact: the requiring flow is refused when the flows load, so it cannot start anywhere until the file returns or the requirement is removed.
- The same flow starts again on an artifact where it ran before: refused with `flow-already-ran`, whether that run is going or finished.
- Two people start flows on the same artifact at once: Studio holds the artifact's row while it checks the requirements and starts the run, so the check and the start see the same flow runs.
- A flow run that started before its flow declared a requirement keeps going: requirements are checked only when a run starts.
- The catalog is invalid, so no flow loads: reading an artifact still answers, with no flow to start, and reading the flows answers the refusal as today.
- A flow is listed as requiring a flow that is valid but itself refused for a cycle: it is refused too.

## Requirements *(mandatory)*

### Functional Requirements

#### The flow file

- **FR-001**: A flow file MUST accept an optional `requires`: a list of flow ids, each a safe name, none repeated; an absent `requires` is an empty one.
- **FR-002**: When Studio loads the flows, it MUST refuse a flow that requires an id that is not a valid flow of the workspace, with a problem naming that id, and MUST refuse every flow on a requirement cycle, a flow requiring itself included, with a problem naming the cycle; a flow that requires a refused flow MUST be refused too, so every loaded flow's requirements are loaded flows.
- **FR-003**: Each refused flow MUST keep being listed with its file and problems, as every refused flow is today.

#### Starting a flow run

- **FR-004**: Studio MUST refuse to start a flow with requirements on a new artifact, with the code `requirements-unmet`, a message saying it needs an artifact where its required flows finished, and each required flow id in the problems; it MUST record nothing.
- **FR-005**: Studio MUST start a flow on an existing artifact only when, for every flow id it requires, the artifact has a finished flow run of a flow with that id, whatever the version of that run's copy; otherwise it MUST refuse with `requirements-unmet`, naming each required flow that has not finished there, and record nothing.
- **FR-006**: Studio MUST check the requirements in the same transaction that holds the artifact's row and starts the run; a flow run going on the artifact MUST still be refused with `flow-run-going` first.
- **FR-007**: A flow without requirements MUST start on a new artifact or on an existing one with no flow run going, as before.
- **FR-007a**: Studio MUST refuse to start a flow on an artifact that already has a flow run of a flow with the same id, going or finished, with the code `flow-already-ran` and a message saying the flow already ran on the artifact; it MUST record nothing. On an artifact with a flow run going, `flow-run-going` comes first; `flow-already-ran` comes before `requirements-unmet`.
- **FR-008**: The requirements checked MUST be those of the flow as the workspace holds it when the run starts; a running flow run is never checked again.

#### Reading

- **FR-009**: Reading the flows MUST give each flow's `requires`, so a client knows a flow with requirements needs an existing artifact.
- **FR-010**: Reading an artifact, alone or in the list, MUST give the flows that ran on it, one entry per flow id, each with its name and whether one of its runs finished, derived from its flow runs.
- **FR-011**: Reading one artifact MUST give every valid flow of the workspace with whether it can start on that artifact now and, when it cannot, a reason with the refusal code the start would answer (`flow-run-going`, `flow-already-ran` or `requirements-unmet`), a message, and for `requirements-unmet` the missing flow ids; this MUST come from the same decision the start uses.
- **FR-012**: The API contract and the architecture page MUST describe `requires`, the refusal and the new fields.

#### The web app

- **FR-013**: "Start a flow on a new artifact" MUST offer only flows whose `requires` is empty, and MUST say that flows with requirements start on an existing artifact when it leaves any out.
- **FR-014**: On an artifact, the app MUST offer to start only the flows the artifact says can start, and MUST show each other flow with its reason: the names of the flows that must finish first, that it already ran on the artifact, or that a flow run is going.
- **FR-015**: The artifacts list and an artifact's page MUST show the flows that finished on each artifact.

#### Example and docs

- **FR-016**: The example workspace's `change` flow MUST require `idea`.

### Key Entities

- **Flow requirement**: a flow id a flow lists in `requires`; met on an artifact when the artifact has a finished flow run of that id.
- **Artifact's flows**: per flow id that ran on an artifact, its name and whether one of its runs finished; derived from the artifact's flow runs, never stored apart.
- **Start option**: for one artifact and one valid flow, whether the flow can start there now, and the reason when it cannot.

## Out of Scope *(mandatory)*

- Requiring a particular version of a flow, a particular step, or a finished run's content.
- Running a flow again on an artifact where it ran, which would replace its final result; Status lists it for later.
- Labels on an artifact that describe what happened to it, beyond the flows that ran on it; Status lists them for later.
- Starting a flow automatically when its requirements are met; listeners do that later.
- Showing a refused flow's requirements on an artifact; refused flows stay listed with their problems.
- Migrating existing staging data: requirements are checked only at a run's start, and old flow copies keep working.

## Deployment Context *(mandatory)*

- Studio runs from the repository with Bun, on the operator's machine, its API on `127.0.0.1`, with the web app next to it, as specs 007 and 008 describe. The people are the Quatilo team using it on Quatilo itself (the Pilot).
- Tests use the development database of `docker-compose.yml` and never the staging database; screenshots and browser checks run only in isolated, disposable browsers with no network.

## Critical Invariants *(mandatory)*

- **CI-001**: A flow with requirements never starts on a new artifact (FR-004).
- **CI-002**: A flow never starts on an artifact where a flow it requires has no finished flow run (FR-005).
- **CI-003**: A flow whose requirements name an unknown or refused flow, or form a cycle, is refused when the flows load (FR-002).
- **CI-004**: A flow never starts twice on the same artifact (FR-007a).

## Success Criteria *(mandatory)*

### Measurable Outcomes

Each acceptance criterion MUST be verifiable by a deterministic test or script. Quatilo's own development specs do not require production metrics, launch metrics or rollback metrics.

- **SC-001**: Tests of the start refuse a flow with requirements on a new artifact, on an artifact without the required flow, and on one where it is not finished, and refuse a flow that already ran on the artifact, each recording nothing; removing each check makes its test fail.
- **SC-002**: Tests of loading flows refuse an unknown required id, a self-requirement, two- and three-flow cycles, a repeated id and a requirement on a refused flow, and load a valid chain; removing either check makes its test fail.
- **SC-003**: An API test against the development database reads an artifact's startable flows and starts each one, and the start's answer matches what the artifact said for every flow.
- **SC-004**: Rendered from recorded responses, the artifacts list offers only flows without requirements on a new artifact, and an artifact page offers only the flows the artifact can start and names the missing flow for the others.
- **SC-005**: Walked in the disposable browsers against a real Studio, on a workspace of form steps with a flow that requires another and a third flow without requirements: the flow with the requirement is not offered on a new artifact, shows a flow run going while one is, shows the required flow by name on an artifact where only the third flow finished, and starts on an artifact once the required flow finished; each screen is captured at 1440 and 390 px wide.
- **SC-006**: The full `bun run check` passes.

## Assumptions

- The YAML key is `requires`, a list of flow ids, read as "change requires idea"; the API names the field the same.
- Any finished flow run of the required id counts, whatever the version of its copy (confirmed by the maintainer).
- A flow runs at most once on an artifact (decided by the maintainer); the refusal code is `flow-already-ran`, 409.
- A requirement on a flow refused for any reason refuses the requiring flow too, repeated until no loaded flow requires a refused one: Studio cannot tell whether a refused file's id is the one required, and a flow that can never start should say why.
- The refusal code is `requirements-unmet` with HTTP status 409, as the other refusals of a state that may change; the problems list the missing flow ids.
- An artifact's flows are listed in the order each flow first ran on it, with the name of its latest run's copy.
- The startable list is given on `GET /artifacts/{id}` only, not on the list, to keep reading the list from reading the workspace; when the flows cannot be read, the list is empty.
- The web app uses the artifact's startable list on an artifact and `requires` on a new artifact, never deciding itself.
