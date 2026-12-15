# Feature Specification: The Studio web app shows the cycle

**Feature Directory**: `specs/014-app-cycle-view`

**Created**: 2026-12-08

**Status**: Implemented

**Input**: User description (translated from Portuguese and condensed): "The Studio web app shows the cycle. The maintainer looked at the mockups of a bet cycle (ideation, upstream, downstream, learning) and decided: implement what is possible with what exists today, without evolving the Studio server or building the Orchestrator. Only `apps/studio-web`, using the Studio API exactly as it is on `main`: no new endpoint, no server change; a screen that cannot be done honestly with today's API is left out and listed. A sibling spec writes the example workspace's flows with fixed ids: `idea` (steps `register`, `frame`), `bet` (`evidence`, `decision`; requires `idea`), `change` (`spec`, `plan`; requires `bet`), `learning` (`read`; requires `change`) and the fast lane `fix` (`describe`, `plan`; no requirement). The app reaches those ids through a navigation file shipped with the app, which a company edits when it copies the app: the stages, which flows and steps each shows, the journey order and the primary action; nothing of it hardcoded in components. With a workspace whose flows do not match, the app falls back to today's generic lists. Build: (1) the shell, with the navigation by stage (Ideation, Upstream, Learning; Downstream shown as coming, with no fake data), 'New idea' as the primary action, a Home with the cycle at a glance (artifacts per stage from flow runs) and the open steps where the signed-in person can still react; (2) the artifact as a journey: its flows in order with their state, the latest version of the current step and the next action; (3) the step screens restyled to the mockups, keeping every behaviour and test of today; (4) boards per stage; (5) 'How it works': the flows with what each requires, and the field catalog; (6) a thin-spec meter (fields and words, counted in the app); (7) the artifact's title from a field the navigation file names, accepting one extra read per artifact and saying so. Leave out, as needing Studio: 'waiting for you' filtered by my roles, people's names and roles, per-step dates and the health indicators that need them, live update of lists, stopped bets as a filter, anything of the Orchestrator. Interface text in English."

## Clarifications

### Session 2026-12-08 (delegated mode)

The session that started this spec asked to bring to the maintainer only the questions that truly need him and to go on otherwise; none did, because the input and the docs settle each one. Each answer below is the recommendation taken under that instruction, and the pull request lists them so the maintainer can change any.

- Q: Which stage is an artifact in? → A: The stage whose sections, board or start buttons name the flow of the artifact's latest flow run (highest ordinal); a flow belongs to at most one stage, and a file that names one flow in two stages does not match. An artifact with no flow run, or whose latest flow no stage names, is in no stage and shows only in All artifacts.
- Q: When does the navigation file "not match" the workspace? → A: When it is not a valid file, or when any flow id it names is not among the flows `GET /flows` answers, or any step it names is not a step of that flow, or the title field it names is not a field the step declares, or when one flow is named in two stages. The app then shows today's generic screens and says why on Home. A partial match is not used: half a cycle would hide artifacts without saying so.
- Q: Which open steps does Home list for the signed-in person? → A: The current steps of running flow runs that are open and where `GET …/steps/{step}` answers an `approve`, `request-revision` or `save-input` action for the caller, with whether they already reacted to the current version. Not filtered by the step's roles: the step read does not say which roles the caller holds (Out of Scope).
- Q: Where does the title come from when the file names no field? → A: From the first field the named step declares, so the file works whatever the sibling spec names that field. Its value is the first non-empty one of: an approver's snapshot of the finished step; the field's read-only value; the caller's own input; an input of the step's history. Its first line, cut at 80 characters. Without one, or on an artifact where the title's flow never ran (no read then), today's name (the first flow's name and the id's first eight characters). Only a title read from a finished step is kept, per signed-in account, and dropped when the account signs out or another signs in, since a title may come from the caller's own input; any other title is read again on each screen change.
- Q: What is a "thin spec"? → A: The navigation file names the steps that show the meter and a word limit for each. The meter counts the version's read-only fields that hold a value, which everyone sees alike, and the words of their values, gives the reading time at 200 words a minute, rounded up to whole minutes, and says "Thin" when the words are within the limit, "Long" above it. The example file gives the `change` flow's `spec` step a limit of 500 words, an example value a company changes.
- Q: Where does the navigation file live? → A: In the app's own folder, taken in when the app's server builds the page, so a company edits it and restarts the app; a file that cannot be read still lets the app start, and falls back. Its format is the plan's.
- Q: Where does an artifact of a stage show when its running step is not on the stage's board, or its flow is on no board column? → A: In a column "Other steps" after the board's columns, so a stage's count always adds up.
- Q: Where does an artifact whose latest flow finished show? → A: In its stage's board, in a last column "Finished", and in Home's count for that stage as finished; its cards say which journey flow can come next, or that the journey ended there or that the flow is not in the journey.

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script.

The people are the **contributors** and **approvers** of `docs/product/people.md`, using the Studio web app, the reference client of the Studio API. Everything here belongs to the **Studio web app** (`apps/studio-web`); **Studio** is unchanged, and the Orchestrator is not involved.

### User Story 1 - Home shows the cycle at a glance and what I can act on (Priority: P1)

A person signs in and lands on Home. The sidebar lists Home, All artifacts, each stage of the navigation file with its board and sections, Downstream as coming, and How it works; at its top, "New idea" starts the `idea` flow on a new artifact and opens its first step. Home shows one card per stage with the number of artifacts in it and how many are at each step of its board or finished and waiting for the next flow; Downstream shows "Comes with the Orchestrator" and no number. Below, the open steps where the person can still react, each with the artifact's title, the flow and step, where it is in the journey, and whether they already reacted.

**Why this priority**: It is the entry to the cycle; without it the rest of the screens are unreachable in order.

**Independent Test**: From recorded `GET /flows`, `GET /artifacts` and step answers, decide the stages, counts and open steps with the pure domain and render Home without a browser; capture it in the disposable browsers against a real Studio.

**Acceptance Scenarios**:

1. **Given** the navigation file and a workspace whose flows match it, **When** the person opens the app, **Then** the sidebar shows the stages by label in the file's order, each with its board and sections, Downstream marked as coming and not clickable, and a "New idea" button.
2. **Given** artifacts whose latest flow runs are `idea` at `register`, `bet` at `decision` and a finished `idea`, **When** Home is shown, **Then** Ideation counts 2 (1 at register, 1 finished) and Upstream counts 1 (at decision).
3. **Given** an open step where the caller's actions include `approve`, **When** Home is shown, **Then** it lists that step with the artifact's title, "Not reacted yet" when the caller has no reaction on the current version, or their reaction when they have one, and opening it goes to the step.
4. **Given** "New idea" is clicked, **When** Studio starts the flow run, **Then** the app opens the flow run's first step; **when** Studio refuses, **then** the app shows the refusal.
5. **Given** a workspace whose flows do not match the navigation file, **When** the person opens the app, **Then** Home is today's artifacts list with its start form, the sidebar today's, and a note says which names of the file the workspace lacks.

---

### User Story 2 - An artifact reads as a journey (Priority: P1)

Opening an artifact shows its title, then its journey: each flow of the file's journey order as a card with its state, finished, running at a step with the step's state, can start, or blocked with the flows that must finish first; then other flows that ran on it, such as a fix. Beside it, the next action: open the current step to react, ask AI again after a failed round, wait while AI writes, or start the next flow that can start. Below, the latest version of the current step: its fields with values and the rule's progress.

**Why this priority**: The journey is how a person sees where one piece of work stands and what comes next.

**Independent Test**: Decide the journey and the next action from recorded artifact and step answers with the pure domain, and render the screen without a browser.

**Acceptance Scenarios**:

1. **Given** an artifact where `idea` finished and `bet` runs at `decision`, open, **When** it is shown, **Then** the journey reads idea finished, bet running at "decision" step 2 of 2 with the rule's progress, change blocked until bet finishes, learning blocked until change finishes, and the next action opens the decision step.
2. **Given** an artifact where `idea` finished and nothing runs, **When** it is shown, **Then** bet reads "Can start" and the next action starts `bet`; starting it opens its first step.
3. **Given** an artifact whose current step's round failed and the caller may retry, **When** it is shown, **Then** the next action reads "Ask AI again" and goes to the step.
4. **Given** an artifact where `fix` ran, **When** it is shown, **Then** fix is listed under other flows with its state.
5. **Given** the generic mode, **When** an artifact is opened, **Then** it shows today's artifact screen.

---

### User Story 3 - Boards and sections per stage (Priority: P2)

Each stage with a board shows one column per step the file names, with each artifact whose running flow run is at that step as a card: its title, the step's state and version; and a last column, Finished, of artifacts whose latest flow is the stage's and finished. Each section lists the artifacts whose latest flow is one of the section's flows. A stage may offer a start button, such as "New fix".

**Why this priority**: Boards show where the work piles up, but Home and the journey already reach every artifact.

**Independent Test**: Decide the columns from recorded artifacts with the pure domain and render the board without a browser.

**Acceptance Scenarios**:

1. **Given** Upstream's board names `bet.evidence`, `bet.decision`, `change.spec`, `change.plan`, `fix.describe` and `fix.plan`, **When** the board is shown, **Then** it has those six columns in that order and the Finished column, each card in the column of its running step.
2. **Given** a stage with a start button for `fix`, **When** it is clicked, **Then** the app starts `fix` on a new artifact and opens its first step.
3. **Given** a section of `change`, **When** it is shown, **Then** it lists only the artifacts whose latest flow run is `change`.

---

### User Story 4 - The step screen in the cycle (Priority: P2)

A step reads as in the mockups: its eyebrow names the artifact, the flow, what the flow requires and the step's place in it; the title is the step's name with the artifact's title under it. Everything today's step screen shows and does stays: AI-filled fields with comments, the person's own inputs, the questions AI added, the reactions panel with what is missing, the history and the round's state. The sidebar adds the artifact's flows in journey order. A step the file names for the meter shows it above the fields.

**Why this priority**: The step is where work happens; it already works, so this is presentation in the cycle's frame.

**Independent Test**: Every existing step-page test keeps passing; render the step with the meter and the journey and check them.

**Acceptance Scenarios**:

1. **Given** today's step-page tests, **When** they run, **Then** they pass unchanged.
2. **Given** the `change.spec` step with read-only fields holding 290 words in 3 fields, **When** it is shown, **Then** the meter reads "Thin spec · 3 fields · 290 words · 2 min read"; **given** 620 words, **then** it reads "Long" and that it is over 500 words.
3. **Given** the generic mode, **When** a step is shown, **Then** it shows no journey and no meter.

---

### User Story 5 - How it works (Priority: P3)

A screen lists the workspace's flows in journey order, then the others: id, name, what each requires, its steps with whether each is a form or AI-written, and each step's rule; the flows Studio refused, with why; the catalog's components with their descriptions and props; and the stages of the navigation file with the flows and steps each shows, or why the file does not match.

**Why this priority**: It explains the configuration behind the screens; it decides nothing.

**Independent Test**: Render it from recorded `GET /flows` and `GET /catalog` answers.

**Acceptance Scenarios**:

1. **Given** the `bet` flow requires `idea` and its `evidence` step's rule is two people with product and engineering, **When** How it works is shown, **Then** its row reads requires idea and "2 people · product, engineering".
2. **Given** a catalog with `text`, `textarea` and `number`, **When** it is shown, **Then** each is listed with its description and props.

### Edge Cases

- The navigation file is not valid JSON or lacks a required key: generic mode, with the problem on Home.
- A flow the file names was refused by Studio: it is absent from the flows, so generic mode, naming it.
- `GET /flows` is refused or unreachable: the screens show the refusal as today; the navigation is decided once the flows arrive.
- An artifact with no flow run: in no stage; listed in All artifacts.
- A step read refused or unreachable for a title: the artifact keeps today's name.
- A step read refused for Home's list: that step is left out of the list, and the list says how many steps could not be read.
- A flow run whose steps are all finished but the run is still `running` for a moment: its current step is its last one, as today.
- A primary action or a stage's start button whose flow requires others: the file is still valid, but the button is not shown, since Studio never starts such a flow on a new artifact; How it works says so.
- A route to a stage or section the file does not have: Home's text says it does not exist.
- The meter on a version with no value yet (AI writing): no meter.
- Before the flows arrive after sign-in: the sidebar and Home show that they are loading, never the generic mode for a moment.
- Width 390 px: the sidebar becomes the top strip as today, the stage cards and board columns stack.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The web app MUST read a navigation file from its own folder, holding the primary action (label and flow), the title source (flow, step, optional field), the journey order (flow ids), the stages in order (id, label, sections of flows, a board of flow and step pairs, start buttons, or a "coming" text instead) and the meter steps (flow, step, word limit). No flow, step or field id MUST appear in the app's code outside this file and the test fixtures.
- **FR-002**: The app MUST use the file only when it is valid and every flow, step and field it names exists in the flows Studio answers; otherwise it MUST show today's generic screens and say on Home which names do not match.
- **FR-003**: The sidebar MUST list Home, All artifacts, each stage with its board and sections, a coming stage marked as coming and not clickable, its text on Home, and How it works; the primary action and each stage's start button MUST start their flow on a new artifact and open the first step, and MUST be shown only when that flow requires none.
- **FR-004**: Home MUST show, per stage, the number of artifacts in it and per board column and finished column; a coming stage MUST show its text and no number.
- **FR-005**: Home MUST list the open steps where the caller's actions include a reaction or an input, with the artifact's title, the flow and step, the place of the flow in the journey and whether the caller reacted to the current version.
- **FR-006**: The artifact screen MUST show the journey flows in order with one of: finished, running (step, its state, place in the flow), can start, blocked (with the flows that must finish), or waiting for the flow run going; then the other flows that ran; the next action; and the current step's latest version with the rule's progress.
- **FR-007**: Boards MUST place each artifact in the column of its running flow run's current step, in the Finished column when its latest flow is the stage's and finished, or in Other steps when its running step is not on the board; sections MUST list the artifacts whose latest flow is one of theirs.
- **FR-008**: The step screen MUST keep every behaviour of today's and add the artifact's title, what the flow requires, the artifact's flows in journey order and, for a step the file names, the meter.
- **FR-009**: How it works MUST list the flows with requirements, steps, form or AI, and rules; the refused flows; the catalog's components; and the stages of the file.
- **FR-010**: The artifact's title MUST come from the field the file names, read with one step read per artifact where the title's flow ran, on the screens that show titles, kept per signed-in account; a missing value or a refused read MUST leave today's name.
- **FR-011**: The app MUST use only the Studio API as it is on `main`, with no new endpoint, field or server change.
- **FR-012**: Every decision of FR-002 to FR-010 MUST be a pure function in `src/domain/` with fast tests; the screens MUST have render tests from recorded answers.
- **FR-013**: Interface text MUST be English, and usernames MUST be shown as Studio gives them.

### Key Entities

- **Navigation file**: what the company edits: primary action, title source, journey, stages, meters. Not part of the workspace; Studio never reads it.
- **Stage**: an id, a label, sections (id, label, flows), a board (flow and step pairs), start buttons; or a "coming" text.
- **Journey entry**: a flow of the journey order with its state on one artifact.

## Out of Scope *(mandatory)*

Each needs Studio or the Orchestrator, so it is left out and listed in the pull request:

- "Waiting for you" filtered by the caller's roles: the step read does not say which roles the caller holds.
- People's names and roles beside usernames: no API answers `teams/`.
- Per-step dates and the flow-health indicators built on them (idea to decision, decision to learning, revision rounds per step): the API gives a flow run's start and finish, not a step's.
- Stopped bets as a filter, and any count of decisions such as "stop" or "build": it needs a field's approved value per artifact in the list.
- Live update of Home, boards and sections: the updates stream is per artifact; the artifact and step screens keep following theirs.
- Downstream (executions, production, lifecycle), the Orchestrator's timeline entries, listeners, services and the secrets of How it works.
- Links between artifacts ("born from the learning of …").
- New catalog components the mockups draw (choice, mockup, experiment, evidence scale), and the "Choose" buttons of variants.
- Anything that changes Studio, the API or the workspace.

## Deployment Context *(mandatory)*

The Studio web app runs on a company's machine behind `quatilo up`, or as staging on the maintainer's LAN, passing `/api/*` to Studio over plain HTTP; people sign in with local accounts. Pilot scale: tens of artifacts, so one extra read per artifact and per open step is acceptable. No new port, endpoint or setting beyond the navigation file.

## Critical Invariants *(mandatory)*

- The app shows only what Studio answered: no count, state or name it did not read, and no fake data for Downstream.
- Every action still goes to Studio, which decides it again; the app offers a start only where Studio's answers say it can start.
- A navigation file that does not match never hides an artifact: the app falls back to listing every one.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Fast tests cover the navigation file's checks and fallback, the stage of an artifact, the counts, the board, the journey states, the next action, Home's list, the title and the meter, each with its failure path.
- **SC-002**: Render tests cover Home, a board, a section, the journey, How it works, the step with the meter, and the generic mode; every test of today's screens still passes.
- **SC-003**: The flows are walked in the disposable browsers against a real Studio at 1440 and 390 pixels, and the captures are reviewed.
- **SC-004**: `bun run check` passes.

## Assumptions

- The sibling spec's flow and step ids are as the input lists; field names are not relied on.
- A finished flow run's last step holds its final version.
- "Can still react" means Studio offers the caller a reaction or an input now; a person may change their reaction while the version is open, so steps they reacted to stay listed, marked.
