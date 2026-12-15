# Feature Specification: Artifact title

**Feature Directory**: `specs/028-artifact-title`

**Created**: 2026-12-09

**Status**: Implemented

**Input**: The workspace identifies a field from which Studio records an artifact title. People can edit it through the API; their edits take precedence over later AI values and are recorded as activity. Investigate the execution identifier in pull-request-ready activity.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Recognize an artifact (Priority: P1)

A person using a company's app recognizes an artifact by a title supplied by the workspace's flow, without the app guessing which field to read.

**Why this priority**: The title is shared by every client.

**Independent Test**: Record a version containing the workspace's designated field, then read the artifact through each API operation that returns it.

**Acceptance Scenarios**:

1. **Given** an artifact with no title value, **When** a client reads it, **Then** its title is null.
2. **Given** a workspace that identifies a field, **When** that field gains a title in a version, **Then** Studio stores it on the artifact and returns it in every artifact representation.
3. **Given** no human title edit, **When** a later version supplies the designated field, **Then** the stored title follows the latest value.

### User Story 2 - Rename an artifact (Priority: P1)

A signed-in person corrects the title, and the correction remains in effect when AI writes later versions.

**Why this priority**: People own the final name.

**Independent Test**: Rename an artifact, read its title and activity, then record a later version with a different designated field value.

**Acceptance Scenarios**:

1. **Given** an artifact, **When** an authenticated person changes its title, **Then** the new title is stored and activity identifies the person and time.
2. **Given** a person has changed the title, **When** a later version supplies a different title field, **Then** the person's title remains.
3. **Given** an unauthenticated caller, **When** it attempts a title change, **Then** no change or activity is recorded.

### User Story 3 - Associate a pull request with its execution (Priority: P2)

A client identifies the execution associated with a pull-request-ready activity when Studio can determine it from recorded facts.

**Why this priority**: The client should not have to guess which execution opened a pull request.

**Independent Test**: Project an execution step and its corresponding Runner pull-request-ready fact and inspect the artifact activity.

**Acceptance Scenarios**:

1. **Given** recorded evidence linking a Runner work item to an execution, **When** Studio projects its pull-request-ready fact, **Then** activity includes the corresponding execution identifier.
2. **Given** no unambiguous recorded link, **When** Studio projects the fact, **Then** it does not invent an execution identifier.

### Edge Cases

- A missing, empty, or invalid title field must not produce an invented title.
- A human edit and a version arriving concurrently must not allow AI to overwrite the human edit.
- Title changes and activity recording must not leave partial results on failure.
- A workspace without a title declaration continues to work.
- A pull-request-ready fact without a resolvable artifact or execution must not be associated with an unrelated artifact or execution.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The workspace MUST be able to designate the field that supplies an artifact title without Studio hard-coding a flow.
- **FR-002**: Studio MUST persist the artifact title when a designated field gains a usable value in a version and return null until a title exists.
- **FR-003**: Before a person edits the title, later usable values of that field MUST update the stored title.
- **FR-004**: A signed-in person MUST be able to change an artifact's title through an authenticated API operation.
- **FR-005**: Once a person changes the title, AI-written fields MUST NOT overwrite it, including when writes race.
- **FR-006**: Studio MUST record each person's title change as a fact naming the person and time and expose it in artifact activity.
- **FR-007**: Every API representation that returns an artifact MUST include its persisted title.
- **FR-008**: The example workspace MUST designate a title field and instruct the appropriate step skill to write it.
- **FR-009**: Studio MUST expose the execution identifier on pull-request-ready activity when it can establish it unambiguously from recorded data; otherwise document the limitation without fabricating a link.
- **FR-010**: Studio's reference web app remains feature-frozen and continues to compile and pass its existing tests.

### Key Entities *(include if feature involves data)*

- **Artifact**: The piece of work whose persisted title is shared by all clients.
- **Title field**: The workspace-designated field whose version value supplies the title until a person edits it.
- **Title-change fact**: An immutable record of a person's change, including the actor and time.
- **Execution**: The execution associated with a work item that may report a ready pull request.

## Out of Scope *(mandatory)*

- New features in the Studio web app.
- Changes to a pilot company's app or to staging.
- A general mechanism to edit finished step versions.

## Deployment Context *(mandatory)*

- Studio serves authenticated clients in a company's environment; the workspace is configured by that company and Runners and Orchestrator communicate through recorded facts.

## Critical Invariants *(mandatory)*

- **CI-001**: A human-edited title is never overwritten by a later or concurrent AI version (FR-005).
- **CI-002**: A human title change and its actor/time fact are recorded together or not at all (FR-006).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Deterministic tests cover null, generated, updated, and human-edited titles in every artifact representation.
- **SC-002**: Deterministic tests cover authentication, title-change activity, failed writes and competing human/AI updates.
- **SC-003**: Deterministic tests prove execution correlation when evidence permits it and do not manufacture it when it does not.
- **SC-004**: The existing reference web app compiles and its tests pass without new features.

## Assumptions

- The current account authentication and activity mechanisms are reused.
- The designated title field produces a text value; invalid or absent values do not change the stored title.
