# Feature Specification: Studio web app parity with the Studio API

**Feature Directory**: `specs/070-studio-web-parity`

**Created**: 2026-12-14

**Status**: Implemented

**Input**: The Studio web app, the reference client of the Studio API as [Studio](/architecture/studio#studio-api) describes it, offers everything the API on `main` offers, with a good experience. An audit of the API against the app's screens finds the gaps; this feature closes those no other feature in progress closes: Home and the artifacts list on the versioned list with its filters (work needing me, archived, flow, step, changed since) and the one collection stream, and the remaining gaps the audit finds (the library history and the files of a version).

## Clarifications

### Session 2026-12-14

The lead of this work answered the scope in its brief; the rest are assumptions recorded below.

- Q: Which gaps does this feature close? → A: The versioned list with its filters and the collection stream, on Home and the artifacts list, and what else the audit finds that no other feature in progress covers. Anchored comments and the HTML mockup (spec 062), the execution stopped for a person and its resolution (spec 061), and the launch on an artifact (spec 064) belong to other features.
- Q: Does it change Studio? → A: No. The app uses only what the API on `main` already answers.
- Q: Which screens keep the unversioned list? → A: The stage boards, the How it works screen and the artifact page's journey keep reading full artifacts, since a summary does not carry every flow run; Home, the artifacts list and the archived list move to the versioned list.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - What waits for me (Priority: P1)

A signed-in person opens Home and sees the work Studio says needs their action now, without the app reading every open step of every artifact, and Home stays current through one connection.

**Why this priority**: Home is where a person starts; it must stay right and cheap as work grows.

**Independent Test**: With work that needs the person, work they already reacted to and a failed round, render Home from the fake API and check the items and the reads made.

**Acceptance Scenarios**:

1. **Given** open steps where the person has not reacted, steps they reacted to and a failed round, **When** Home loads, **Then** the steps on "Waiting for you" are exactly the artifacts Studio's work-needing-me filter answers, unreacted steps as questions or approvals and the failed round as a round to ask again; review waits of executions, read from activity, follow them as their own rows.
2. **Given** Home is open, **When** any artifact changes, **Then** Home reads its lists again after one collection signal, with one connection whatever the number of artifacts.
3. **Given** the collection connection drops, **When** it comes back, **Then** Home reads again, and the live indicator says while it is not current.
4. **Given** more work needing the person than Home reads at once, **When** Home loads, **Then** it says that more waits and links to the filtered list.

### User Story 2 - Find work (Priority: P1)

A person filters the artifacts list by archive state, flow, current step, work needing them and changes since a moment, and pages through it.

**Why this priority**: Every filter of the API must be reachable from the reference app.

**Independent Test**: Apply each filter alone and together on the fake API and check the query sent, the rows shown and the paging.

**Acceptance Scenarios**:

1. **Given** active and archived artifacts, **When** the person chooses Active, Archived or All, **Then** the list shows those, and archived rows offer Unarchive.
2. **Given** a chosen flow, **When** the person chooses one of its steps, **Then** only artifacts whose latest flow run is of that flow and still running at that step show, as Studio's list decides; the step choice is offered only with a flow.
3. **Given** "Needs me" and a "Changed since" choice, **When** both apply, **Then** the list sends both and shows only what Studio answers.
4. **Given** a page with a continuation, **When** the person chooses "Load more", **Then** the next page appends without repeating an artifact already shown.
5. **Given** filters chosen, **When** the person copies the address or goes back, **Then** the same filters apply.
6. **Given** the list open, **When** a collection signal arrives, **Then** a list showing one page reads again by itself, and a longer list says it changed and offers Refresh.

### User Story 3 - Files and their history (Priority: P2)

A person reads the library history in words, with step names and times, and downloads any file a version holds.

**Why this priority**: The API serves these; the app shows raw identifiers and file names that cannot be opened.

**Independent Test**: Render the library and a version from fixtures and check the wording and the download calls.

**Acceptance Scenarios**:

1. **Given** a library history entry with a flow run, step and version, **When** the artifact page shows it, **Then** it names the flow, the step and the version and gives the time, not identifiers.
2. **Given** a version with files, **When** the person chooses one, **Then** the app downloads it through the API with the person's token.
3. **Given** a download refused, **When** it fails, **Then** the app says why.

### Edge Cases

- A page with no rows and a continuation: the list says nothing matched yet and keeps "Load more".
- A cursor refused: the app starts again from the first page once; if that read is refused too, it shows the refusal and keeps the rows shown.
- A step filter without a flow is never sent; changing the flow clears the step.
- A refusal or Studio not answering keeps what the list showed and says the list could not be read.
- A signal during a read causes one more read; the last read wins.
- An unknown flow or step in the address shows an empty list, as Studio answers.
- Library history of a flow run the artifact no longer lists, or a missing step index, falls back to generic wording.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The app's port MUST offer the versioned artifact list with every filter, limit and cursor of its contract, and the collection stream, through the HTTP adapter, the in-memory fake and the shared contract suite.
- **FR-002**: Home's "Waiting for you" MUST come from the work-needing-me filter of the active list, reading at most a bounded number of pages, and read a step only for the open steps it lists.
- **FR-003**: A failed round on that list MUST show as a round the person can ask again, linking to its step.
- **FR-004**: Home and the artifacts list MUST follow list changes through the one collection stream: read after it is ready, read again on each signal and after reconnecting, and show the live state; Home MUST NOT open one updates stream per artifact.
- **FR-005**: Home's "Moving forward" and review waits MUST come from bounded pages of the active versioned list, reading activity only for the artifacts whose latest flow run finished, where executions run, and for those on "Waiting for you", whose path marks need it.
- **FR-006**: The artifacts list MUST offer archive state (Active, Archived, All), flow, step of that flow, needs me, stopped executions and changed since (any time, the last 24 hours, 7 days or 30 days), kept in the address, and page with "Load more" without repeating an artifact.
- **FR-007**: Archived rows MUST offer Unarchive, and the archived screen MUST be the list with Archived chosen.
- **FR-008**: The library history MUST name the flow, step and version from the artifact's flow runs, and show times the way the rest of the app does.
- **FR-009**: Each file of a version, on the step page and the version page, MUST be downloadable through the version file operation.
- **FR-010**: Refusals of every new call MUST be shown in the app's refusal wording, keeping what was shown before.
- **FR-011**: The parity table (API operation, screen, done or missing, and who closes it) MUST be written for a pilot company's app team outside the repository.
- **FR-012**: Home MUST keep spec 061's stopped executions from the versioned list: the needs-me artifacts with a stopped execution the person may resolve as rows of "Waiting for you", and the "Stopped executions" view from the list's `executionStopped` filter.

### Key Entities

- **Artifact summary**: what the versioned list answers per artifact: id, title, who created it and when, when it last changed, archive state, and its current or latest flow run with its current step.
- **List filters**: archive state, flow, step, needs me, changed since; the app's own state, kept in the address.

## Out of Scope *(mandatory)*

- Any change to Studio, its API or its contracts.
- Comment anchors and the HTML mockup viewer (spec 062), the resolution of an execution stopped for a person (spec 061) and the launch on an artifact (spec 064).
- Moving the stage boards, How it works and the artifact journey off the unversioned list.
- A free date picker for "changed since", saved filters, sorting other than Studio's order.
- Signalling role-file changes, which Studio does not signal.

## Deployment Context *(mandatory)*

- The app runs on the company's machine or local network, started by `quatilo up`, and reaches Studio only through its API with the signed-in person's token; people of the company reach it, not the internet.

## Critical Invariants *(mandatory)*

- **CI-001**: The steps Home's "Waiting for you" lists are only what Studio's work-needing-me filter answers for the signed-in person; the app never decides them on its own from other reads. Review waits of executions are a separate row read from activity (FR-002, FR-005).
- **CI-002**: A collection signal or a reconnection always leads either to a new read, on Home and on a list showing one page, or to a notice that the list changed, on a longer list, so a change is never left unseen while the indicator says live (FR-004).

## Success Criteria *(mandatory)*

- **SC-001**: The shared contract suite passes on the fake and on Studio started as a process for the list with each filter, paging and the collection stream's ready and changed signals.
- **SC-002**: Fast tests check every filter's query, the address round trip, paging without repeats, the refresh decision, Home's items from the needs-me list and the library wording.
- **SC-003**: Home opens at most one collection connection whatever the number of artifacts, shown by a test on the fake.
- **SC-004**: Screens of Home, the filtered list, the archived list, the artifact library and a version with files are captured in a disposable browser against a running app and reviewed.

## Assumptions

- Home reads up to five pages of 100 for each of its lists; more than that is said and linked, not read.
- "Changed since" offers fixed windows; the instant is measured from the person's clock when a first page is read (a filter change, Refresh or an automatic reread) and reused for every "Load more" of that read, so the cursor matches its query; the address keeps the window, not the instant.
- An execution can still run while a later flow runs on the same artifact; Home then shows that artifact as moving from its flow, not its execution, and misses a review wait of that execution.
- Items Studio no longer lists as needing the person, such as a step they already reacted to, leave "Waiting for you"; the step and the artifact still show them.
- The versioned summary carries no list of finished flows, so list rows show the latest flow and its step instead of one tag per finished flow.
