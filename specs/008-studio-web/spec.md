# Feature Specification: The Studio web app

**Feature Directory**: `specs/008-studio-web`

**Created**: 2026-12-08

**Status**: Implemented

**Input**: User description (translated from Portuguese and condensed): "Spec 008 of Quatilo: the Studio web app, the reference front of the Studio API. The maintainer decided (2026-12-08): a simple React web app lives in this repository with Quatilo, optional, the reference client of the Studio API; it exists to test Quatilo now and every time the product evolves, and as a starting point for companies (a later `quatilo template` command will copy it with a standard workspace: design it so it can be copied, but do not build the command). It uses only the public Studio API, never the database. It is built from the maintainer's own design-system components, copied into this repository, and matches the static mockups of three target screens, except that the 'private position' screen is obsolete: the group experience is AI-filled read-only fields, comments and reactions. Screens: sign in (username and password); the artifacts list and starting a flow (on a new artifact or an existing one); a step, with fields rendered from the version's own structure through a component map keyed by catalog component (text, textarea, number; an unknown component gets a visible fallback), read-only fields filled by AI with comments, inputs each person fills (own values only), dynamic fields, required fields gating the approve and request-revision buttons, reactions with the rule's progress (minimum and roles), version history, a round in progress or failed with retry, and the refresh-only live signal (refetch on signal; say when the stream is silent). Interface text in English. `quatilo up` also serves the app, so the maintainer opens one URL after `quatilo up` and `quatilo user add` and walks the example idea flow end to end with the real Runner. If the API lacks something a screen needs, add it in this spec when small; otherwise ask."

## Clarifications

### Session 2026-12-08

Run in delegated mode. The input above and the pages it builds on answer the design: docs/architecture/studio.md for the API and the step, docs/product/non-goals.md and docs/architecture/decisions.md for the web app's place (React, the reference client, optional, only the API), and specs/007-studio/contracts/api.md for the bodies. No question was left that they do not answer, so none was sent to the maintainer. The choices this spec makes where they are silent are listed under Assumptions, each as a default the maintainer can change in review.

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script. Quatilo development specs do not require production metrics.

The people are the roles of docs/product/people.md: **contributors** and **approvers**, who use Studio through the web app; **platform operators**, who start Quatilo and create accounts; and **engineers** of a company, who may copy the app as the start of their own. Every behavior here belongs to the **Studio web app**, a client of **Studio** (docs/product/components.md), except two small changes: the `quatilo` CLI starts the web app with Studio and the Runner, and Studio's step response names the fields its flow declares (FR-024). The web app decides nothing Studio decides: it shows what the API answers and sends what a person does, and Studio checks every write again.

### User Story 1 - Walk the idea flow in a browser (Priority: P1)

An operator runs `quatilo up` with the example workspace and `quatilo user add` for a person of its team. The person opens the one address `quatilo up` printed, signs in with their username and password, starts the `idea` flow on a new artifact, writes the idea in the form step and approves it. The AI step shows that AI is writing; when the version arrives, the page refreshes by itself and shows `problem`, `audience` and `value` filled by AI and any question AI added as an input. The person comments on a field, answers the questions, requests a revision, sees version 2 arrive, approves it, and sees the flow run finished.

**Why this priority**: The maintainer tests Quatilo through this app now and each time the product evolves; walking the example flow end to end is the reason it exists.

**Independent Test**: With a real `quatilo up` and the real Runner, drive the app's pages in a browser through the whole `idea` flow, and check after each action what the page shows and what Studio's API answers.

**Acceptance Scenarios**:

1. **Given** `quatilo up` running, **When** it is ready, **Then** it prints the web app's address along with Studio's, and that address serves the app.
2. **Given** an account made with `quatilo user add`, **When** the person signs in with its username and password, **Then** the artifacts list opens; **When** they give a wrong password, **Then** the sign-in form says the username or password is wrong and keeps them signed out.
3. **Given** a signed-in person, **When** they start the `idea` flow on a new artifact, **Then** its first step opens, with the `idea` input empty and approving disabled until it is filled.
4. **Given** the form step, **When** the person writes the idea and approves, **Then** the step shows as finished and the next step opens in a state that says AI is writing it.
5. **Given** the AI step writing, **When** Studio records its version, **Then** the page shows the new version without a manual reload: AI's fields with their values and the inputs AI added, marked as added by AI, since the flow does not declare them.
6. **Given** version 1 of the AI step, **When** the person fills the required inputs and requests a revision, **Then** the page shows AI writing version 2 and, once recorded, version 2 with version 1 in the history.
7. **Given** version 2, **When** the person approves it, **Then** the step and the flow run show as finished, and the finished step shows its approved version and who approved it.

---

### User Story 2 - A step shows its fields from the version's own structure (Priority: P1)

A step's page draws every field of the current version from the structure the version carries: its component, props, whether it is read-only, whether it is required and its value. Each catalog component the app knows has its own piece: `text` a one-line field, `textarea` several lines, `number` a number. A field whose component the app does not know still appears, with its name, its value as plain data and a note that this app does not show that component. Read-only fields show AI's value; inputs show only the person's own value. A field the flow does not declare, which AI added, is marked as added by AI.

**Why this priority**: The web app is the reference of how a front end uses the catalog: nothing about a flow, a step or a field may be written in its code.

**Independent Test**: Render a step from a recorded response holding a `text`, a `textarea`, a `number`, an unknown component and an added field, and check what each field shows.

**Acceptance Scenarios**:

1. **Given** a version with read-only `textarea` fields holding values, **When** the step opens, **Then** each shows its label and AI's text, and no control to change it.
2. **Given** a version with inputs of `text`, `textarea` and `number`, **When** the person types and leaves the field, **Then** the app saves the value through the API, and a `number` input saves a number, not text.
3. **Given** a field whose component the app does not know, **When** the step opens, **Then** the field shows its name, its value as data and a note naming the unknown component; the page does not fail.
4. **Given** a field the step's flow does not declare, **When** the step opens, **Then** it is marked as added by AI.
5. **Given** a `number` input with text that is not a number, **When** the person leaves the field, **Then** the app says it is not a number and saves nothing.

---

### User Story 3 - People react, and the page shows the rule's progress (Priority: P1)

On an open step, the person approves the current version or requests a revision. The buttons follow what the API says the person may do now: approve and request revision stay disabled while a required input of theirs is empty, with a note naming it, and request revision does not appear on a step without a revision skill, which the step response says. The sidebar shows the rule: how many counted people reacted out of the minimum, each required role and whether someone who holds it reacted, and each person's last reaction with their roles and whether it counts. The person's own reaction is marked, and they may change it while the version is open.

**Why this priority**: Every step finishes with a person's approval (constitution, principle II); the page must show what is missing without deciding it.

**Independent Test**: Render steps from recorded responses for each case (inputs unfilled, rule half met, reaction that does not count, no revision skill) and check the buttons, notes and sidebar; drive a reaction through the API and check that the page shows Studio's answer.

**Acceptance Scenarios**:

1. **Given** a required input the person has not filled, **When** the step opens, **Then** approve and request revision are disabled and a note names the input.
2. **Given** the person types a value into it, **When** the value is filled and valid, **Then** both buttons are enabled.
3. **Given** a step without a revision skill, **When** it opens, **Then** request revision is not offered.
4. **Given** a rule of two people with roles `product` and `engineering`, and one approval by a person with `product`, **When** the step opens, **Then** the sidebar shows one of two people and the `engineering` role still missing.
5. **Given** a reaction from a person without one of the step's roles, **When** the step opens, **Then** that reaction is listed as not counting.
6. **Given** Studio refuses a write, for example because the version is no longer current, **When** the person acted, **Then** the page says why in plain words and reloads the step.
7. **Given** an empty required input, **When** the person types a value and, without leaving the field, clicks approve, **Then** the button was enabled by what they typed, the app saves the input, and the approval reaches Studio.

---

### User Story 4 - Comments, history and rounds (Priority: P2)

Anyone comments on any field of the current version; each comment shows who wrote it and when, and nobody edits or deletes one. The sidebar lists the step's earlier versions; opening one shows its fields, everyone's inputs, its comments and its reactions, read only. While a round writes, the page says AI is writing and which attempt it is on. When a round failed, the page says so, shows what was wrong with the last result when Studio gives it, and offers to ask again to anyone the API allows.

**Why this priority**: Comments and history are how people discuss a version; a failed round with no way to ask again would stall a flow.

**Independent Test**: Render a step from recorded responses that are writing, failed with problems, and open with history, and check what each shows; drive a comment and a retry through the API.

**Acceptance Scenarios**:

1. **Given** an open version, **When** the person adds a comment on a field, **Then** it appears under that field with their username, and no control edits or deletes it.
2. **Given** a step with earlier versions, **When** the person opens version 1 from the history, **Then** they see its fields with their values, every person's inputs, its comments and reactions, and nothing to change.
3. **Given** a step writing, **When** it opens, **Then** it says AI is writing the next version and the attempt number, and offers no reaction.
4. **Given** a failed round, **When** the step opens, **Then** it says the round failed, lists the problems Studio gives, and offers to ask again; **When** the person asks again, **Then** the step shows AI writing.

---

### User Story 5 - The page follows changes, and says when it cannot (Priority: P2)

While an artifact or one of its steps is open, the page listens to the artifact's updates stream. On each signal it reads what it shows again. When the stream stays silent longer than Studio's keep-alive allows, the page says so, with how long it has heard nothing, and reconnects; it never looks live without a recent message.

**Why this priority**: Rounds take minutes; people must see a new version arrive without reloading, and must not trust a page that stopped listening.

**Independent Test**: Feed the live state a sequence of stream events and times, and check what the indicator says and when the page reconnects; check with a real Studio that a write in one session makes the page of another refetch.

**Acceptance Scenarios**:

1. **Given** a step open in two sessions, **When** one person comments, **Then** the other's page shows the comment without a manual reload.
2. **Given** the stream connected, **When** nothing arrives for longer than the silence limit, **Then** the page says it has had no updates for that long and reconnects.
3. **Given** the stream cannot connect, **When** the page retries, **Then** it waits longer between attempts, up to a limit, and says it is trying again.

---

### User Story 6 - Start a flow on a new or an existing artifact (Priority: P2)

The artifacts list shows every artifact, newest first, with who created it, when, its flow runs and the state of the one going. A person starts any flow the API offers on a new artifact, or on an existing artifact with no flow run going. Flows the workspace holds but Studio refused are listed with their problems, so the operator sees why a flow is missing.

**Why this priority**: Starting a flow is the entry to everything else; an existing artifact is how a second flow, such as `change` after `idea`, runs on the same work.

**Independent Test**: Render the list from recorded responses; drive starting a flow on a new and on an existing artifact through the API and check where the page goes.

**Acceptance Scenarios**:

1. **Given** artifacts with flow runs, **When** the list opens, **Then** each shows its creator, its date and the state of its flow runs, and opening one shows its flow runs and their steps.
2. **Given** an artifact whose flow run is finished, **When** the person starts the `change` flow on it, **Then** the first step of the new flow run opens.
3. **Given** an artifact with a flow run going, **When** the person looks for flows to start on it, **Then** none is offered, and it says a flow run is going.
4. **Given** a flow Studio refused, **When** the person starts a flow, **Then** the refused file is listed with its problems.

---

### User Story 7 - A company copies the app (Priority: P3)

An engineer copies the app's folder as the start of their company's own app. It runs by itself against any Studio address, with its own dependencies and no import of Studio, the Runner or the CLI, and the components a field uses are one map the company extends with the components of its own catalog.

**Why this priority**: The later `quatilo template` command will copy it; the app must not need to be rewritten for that.

**Independent Test**: A check that the app's code imports no other app of the repository and reaches Studio only through its API; the app starts against a Studio address given on its command line.

**Acceptance Scenarios**:

1. **Given** the app's folder, **When** its imports are checked, **Then** none reaches Studio, the Runner, the CLI or the database.
2. **Given** a Studio address, **When** the app starts with it, **Then** it serves the app and its API calls reach that Studio.

### Edge Cases

- The token expires or Studio forgets it: any call answering `unauthenticated` returns the person to sign in, saying their session ended.
- Studio cannot be reached: the page says Studio does not answer, and the sign-in form does not claim the password was wrong.
- A step's version changes while the person types an input: the save is refused as stale, the page says a newer version arrived, reloads, and the person's unsaved text is not silently sent to the new version: a draft belongs to the version it was typed on, and the page drops it when another version is current, showing the person the text it did not send so they can copy it.
- A person reacts while an input of theirs is unsaved: the app saves it first, and reacts only once Studio accepted it.
- A step is waiting (an earlier step is not finished): the page says it waits for the previous step and shows no fields.
- A step has no fields: it shows the reactions only.
- A field's label is missing from its props: the field's name is its label.
- A value is longer than a screen: it wraps, and no layout breaks at 390 px wide.
- An artifact has no flow run: it lists none and offers every flow.
- The flow list is empty, or every flow was refused: starting a flow says so.
- A finished step: no input, comment or reaction controls; its approved version and approvals show.

## Requirements *(mandatory)*

### Functional Requirements

#### Access

- **FR-001**: The app MUST sign a person in with a username and a password through the API and keep the token for later calls, and MUST let them sign out of the app, which forgets the token.
- **FR-002**: The app MUST return the person to sign in, saying the session ended, when any call answers `unauthenticated`, and MUST tell a refused sign-in apart from Studio not answering.

#### Artifacts and flows

- **FR-003**: The app MUST list every artifact the API returns, newest first, each with its creator, its creation time and its flow runs with their state, and MUST show one artifact's flow runs with each step's state.
- **FR-004**: The app MUST start any flow the API offers on a new artifact, or on an existing one with no flow run going, and then open the new flow run's first step; it MUST list the flows Studio refused with their problems.

#### A step

- **FR-005**: The app MUST draw each field of a version from the version's own structure, through one map from a catalog component's name to the piece that shows it, holding `text`, `textarea` and `number`; nothing about a particular flow, step or field may be in its code.
- **FR-006**: A field whose component the map does not hold MUST still appear, with its name, its value as plain data and a note naming the component.
- **FR-007**: A read-only field MUST show its value and no control to change it; an input MUST show only the person's own value and save it through the API when the person leaves the field, converting a `number` input to a number: it accepts only a decimal number, such as `12`, `-3` or `2.5`, and refuses anything else, such as `1e3`, before saving.
- **FR-008**: The app MUST mark a field the step's flow does not declare as added by AI, using the declared field names the step response gives (FR-024).
- **FR-009**: The app MUST offer approve and request revision only on an open step, MUST keep both disabled while a required input of the person's is empty or invalid in what they saved or typed, with a note naming each one, and enabled once what they typed fills them, though Studio's `actions` leaves the reactions out until the inputs are saved; it MUST NOT offer request revision when the step response says the step has no revision skill (FR-024). Studio checks the reaction again when it arrives (FR-010).
- **FR-010**: Before a reaction, the app MUST save every input the person changed on the current version and not yet saved, and MUST react only when Studio accepted them all; a draft typed on another version is never saved.
- **FR-011**: The app MUST show the rule's progress: the counted people out of the minimum, each required role with whether a counted person holds it, whether the rule is met, and each person's last reaction with its roles and whether it counts, the person's own marked.
- **FR-012**: The app MUST let anyone the API allows comment on any field of the current version, and MUST show every comment with its author and time, with no way to edit or delete one.
- **FR-013**: The app MUST list the step's earlier versions and show any of them read only: its fields with values, every person's inputs, its comments, its reactions and the paths and sizes of its files; the current version and a finished step's approved version list their files too.
- **FR-014**: While a round writes, the app MUST say AI is writing and the attempt; when the round failed, it MUST say so, list the problems the API gives, and offer to ask again when `actions` allow it.
- **FR-015**: A finished step MUST show its approved version and the approvals, with no control to change anything; a waiting step MUST say it waits for the previous step.
- **FR-016**: When Studio refuses a write, the app MUST say why in plain words for each refusal code of the API contract and reload what it shows.

#### Following changes

- **FR-017**: While an artifact or one of its steps is open, the app MUST listen to the artifact's updates stream and read what it shows again on each signal and each time the stream opens, a reconnection included, so a change made while it was closed is not missed.
- **FR-018**: When the stream stays silent past a limit longer than Studio's keep-alive, the app MUST say how long it has heard nothing and reconnect; a stream that fails MUST be retried after waits that grow up to a limit; the page MUST never say it is live without a recent message.

#### Look and text

- **FR-019**: The app MUST use the copied design-system components and the step layout of the mockups: a sidebar with the steps and the rule, a main column with the fields; it MUST stay usable at 390 px wide.
- **FR-020**: Every interface text MUST be in English; only content from the API, such as field labels and values, comes from the data.

#### Running and copying

- **FR-021**: The app MUST reach Studio only through its public API, never the database, and MUST import no other app of the repository.
- **FR-022**: The app MUST run by itself against a Studio address given when it starts, serving its pages and passing its API calls, the updates stream included, to that Studio; a quiet stream MUST stay open past Studio's keep-alive, and a stream the browser closes MUST close its call to Studio.
- **FR-023**: `quatilo up` MUST start the web app with Studio and the Runner, stop it with them, refuse to start when its port is taken, and print its address.

#### API change in Studio

- **FR-024**: Studio's step response MUST name the fields the step declares in its flow run's copy of the flow, so a client tells a field AI added from a declared one, and the step's skills, so a client knows whether it takes a revision request; the API contract and its tests MUST say so.

### Key Entities

- **Session (in the app)**: the token and username from signing in, kept by the browser until it expires, is refused, or the person signs out.
- **Component map**: the one table from a catalog component's name to the piece that shows a field of it; a company extends it with the components its catalog adds.
- **Live state**: whether the page is hearing the updates stream, since when, and when to reconnect.

## Out of Scope *(mandatory)*

- The `quatilo template` command and the template's workspace.
- The `mockup` component and any component beyond `text`, `textarea` and `number`; a company adds its own to the map.
- A "private position" screen or any input hidden from the AI; inputs stay as Studio defines them.
- Showing a version's files' content; the app lists their paths and sizes.
- People's display names: Studio's API names people by username only.
- Account management: creating accounts stays with `quatilo user add`; no password change.
- Translations: the interface is in English only.
- HTTPS, rate limiting and any exposure beyond what the operator chooses for the app's address; Studio's API itself stays on `127.0.0.1`.
- A dark theme switch, though the copied tokens hold dark values.
- Building or publishing the app as part of a package or binary.

## Deployment Context *(mandatory)*

- Runs from the repository with Bun, started by `quatilo up` or by hand, on the operator's machine, next to Studio, which listens on `127.0.0.1` only. The app listens on `127.0.0.1` unless the operator names another address, as for a team on the same local network; then anyone who reaches that address reaches Studio's API through it, still needing a token, over plain HTTP.
- The people are the Quatilo team using it on Quatilo itself (the Pilot); accounts are created by the operator.
- Tests use the development database of `docker-compose.yml` and never the staging database; screenshots and browser checks run only in isolated, disposable browsers with no network, never a browser on the developer's machine.

## Critical Invariants *(mandatory)*

- **CI-001**: The app never shows another person's input value of an open version, even when the API gives one; it shows only the caller's `input` (FR-007).
- **CI-002**: The app reacts only after every changed input of the person was saved and accepted (FR-010).
- **CI-003**: A field whose component the map does not hold is shown, never dropped (FR-006).
- **CI-004**: The page never says it is live after the silence limit without a message (FR-018).

## Success Criteria *(mandatory)*

### Measurable Outcomes

Each acceptance criterion MUST be verifiable by a deterministic test or script. Quatilo's own development specs do not require production metrics, launch metrics or rollback metrics.

- **SC-001**: The full `bun run check` passes with tests of the app's decisions (routes, fields, step page, rule progress, refusals, live state), its API client against a real Studio on the development database, and its pages rendered from recorded responses.
- **SC-002**: The example `idea` flow is walked end to end through the app's pages in a browser, against a real `quatilo up` with the real Runner, from sign-in to a finished flow run with a revision in between, and each screen is captured at 1440 and 390 px wide.
- **SC-003**: A rendered step with an unknown component shows that field with its name and value; removing the fallback makes its test fail.
- **SC-004**: A reaction with an unsaved input saves it first and waits for Studio's answer, and a refused save stops the reaction; making the app react without saving, or before the save is accepted, makes its test fail.
- **SC-005**: Fed 46 seconds of silence after a message, the live state stops saying it is live and asks to reconnect, and the page's follow loop opens a new stream and reads again; removing the limit makes its test fail.
- **SC-006**: A check fails when the app imports another app of the repository (the architecture check) or declares a database library or any Quatilo package (a test of the app's manifest).

## Assumptions

- The app is a module of its own, `apps/studio-web`, following docs/architecture/code.md: its page is an adapter, like the dashboard's, its decisions a pure domain, and Studio's API a port with an HTTP adapter, a fake and one contract suite.
- The app's server passes every call under one path prefix to Studio, so the browser talks to one origin and Studio needs no cross-origin settings; this is also how a copied app reaches its Studio.
- `quatilo up` starts the app on `127.0.0.1:4320` by default, with options for its port and the address it listens on; the app is always started, since the Pilot has no other front end.
- People are shown by username; avatars use its first letters.
- An artifact has no title in the API, so the list names each by the flow of its first flow run and the start of its id, or by the start of its id alone when it has no flow run.
- Inputs save when the person leaves the field, and before a reaction; there is no separate save button.
- The silence limit is 45 seconds, three times Studio's 15-second keep-alive; reconnecting waits 1, 2, 4 seconds and so on, up to 30.
- Browser checks drive a standalone build of the page in the disposable browsers, whose API calls a driver outside the browser passes to the real Studio, since those browsers have no network.
