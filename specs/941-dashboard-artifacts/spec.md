# Feature Specification: Dashboard artifacts, library and mockups

**Feature Directory**: `specs/941-dashboard-artifacts`

**Created**: 2026-12-15

**Status**: Implemented; the pull request waits for the maintainer's review

**Input**: The dashboard polish request recorded in `specs/940-dashboard-navigation/spec.md`. This part covers the artifact file library (attached, considered, history, size and limits) and mockups with comments and anchors. Executions, launches and the installation follow in later specs.

## Clarifications

Delegated mode; each choice is the smallest that meets the input.

- Q: Where do artifacts show? → A: An Artifacts tab between Runs and Tables, `#/artifacts` for the list and `#/artifacts/<id>` for one artifact. The keys follow tab order: `1` Runs, `2` Artifacts, `3` Tables.
- Q: Which limits? → A: The ones `docs/architecture/artifacts.md` states: 10 MB per file, 20 considered files, 100 MB per artifact including disregarded files. The dashboard shows them; Studio enforces them.
- Q: How does a mockup show? → A: The version file the `mockup` field names, drawn in a sandboxed frame with no scripts, with each pinned comment as a numbered marker at the fractions its anchor's data gives and the comments listed below. A comment whose anchor has no position, and comments on the field not pinned to the file, are listed without a marker.
- Q: Live? → A: The list and the artifact are read when the view opens. The board's stamp now also changes with Studio's artifacts, library, comments, reactions and steps, so the Runs view follows them.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - List artifacts (Priority: P1)

A person opens Artifacts and sees each artifact newest changed first: title, short id, latest flow and step with its state, library counts and size, comments and when it changed; they search by title, id, flow or creator, and choose active, archived or all.

**Independent Test**: The `DevDatabase` contract reads the list on the fake and on PostgreSQL; domain tests cover the filter.

### User Story 2 - Read an artifact's library (Priority: P1)

A person opens an artifact and sees its library: each file considered or disregarded, its size and media type, to view or download; the considered count against 20 and the retained size against 100 MB; and the history of attachments, considerations, disregards and files rounds added, newest first, with who or which round and version.

**Independent Test**: `libraryView` domain tests; the contract reads library files and actions back.

### User Story 3 - Read mockups and their comments (Priority: P1)

A person sees every mockup field of every recorded version drawn with its pinned comments as numbered markers; clicking a marker moves to its comment.

**Independent Test**: `mockupsOf` domain tests: pins, clamped positions, a pin with no position and loose comments.

### User Story 4 - Read flow runs and versions (Priority: P2)

A person sees each flow run with its steps named from the flow it froze, their state, and each version with its model, fallback, reactions, field values and files.

**Independent Test**: `flowRunsView` domain tests.

### Edge Cases

- A malformed id is refused without a read; an unknown id is a problem.
- A missing or unreadable Studio table is a problem in the view; the Runs view keeps working.
- A mockup whose file is missing, binary or larger than the content reader's limit shows its comments without a preview.

## Requirements *(mandatory)*

- **FR-001**: `DevDatabase` MUST read the artifact list (at most 200, newest changed first) and one artifact with its flow runs, steps, versions, files, fields, comments, reactions, library and library actions (at most 500 of each of the last three).
- **FR-002**: Titles, file names, comment text and anchors, field values and models MUST be masked before they leave the server.
- **FR-003**: The library MUST show the limits of `docs/architecture/artifacts.md` with the current use.
- **FR-004**: A mockup preview MUST run no script and load nothing from the network.
- **FR-005**: The board's stamp MUST change when Studio's artifacts, library, comments, reactions or steps change.
- **FR-006**: The dashboard MUST keep every guarantee in `apps/dashboard/AGENTS.md`.

## Out of Scope *(mandatory)*

- Executions, stopped executions and Resolved, launches, plugins and the installation: later specs.
- Changing anything in Studio, such as considering a file or answering a comment.
- Comments on fields other than a mockup, beyond their count per version.

## Deployment Context *(mandatory)*

A developer and operator tool on one machine, bound to loopback by default, no login, never on the internet; one dashboard per database.

## Critical Invariants *(mandatory)*

- The dashboard never writes.
- Every stored text is masked before it leaves the server.
- Stored mockup HTML never runs a script in the page.

## Success Criteria *(mandatory)*

- **SC-001**: The contract reads Studio's rows back on the fake and on PostgreSQL.
- **SC-002**: Domain and app tests cover the library, mockups, flow runs, the filter, refusals and masking.
- **SC-003**: Screenshots of the list, the library, a mockup with pins, flow runs and dark mode, reviewed.
- **SC-004**: `bun run check` passes.
