# Feature Specification: Artifact execution events

**Feature Directory**: `specs/022-studio-artifact-events`

**Created**: 2026-12-08

**Status**: Implemented; clarified, maintainer approved

**Input**: Expose permitted events for one artifact through Studio so applications can follow its execution and artifact history.

## Clarifications

### Session 2026-12-08

- Q: Where is the allowlist kept? → A: Alan approved one list in code.
- Q: Which events are allowed? → A: Alan approved the nine Orchestrator events and extended the scope to the existing Studio artifact events for versions, reactions, steps and flow runs. The lead decides the remaining schema details.
- Q: How are events presented? → A: Alan approved a reduced projection and failure category without free-text reasons. The lead specified position, type, time, artifact, flow/step/version, username and action where applicable, excluding input, comment and version contents, internal envelopes and session file names.
- Q: How does the app consume the events? → A: A GET and resumable stream feed a reducer and an artifact progress panel including execution, steps, PRs and artifact timeline.

## User Scenarios & Testing

### User Story 1 - Follow an artifact's execution (Priority: P1)

A signed-in person opens an artifact in the reference app and sees its execution runs, steps, outcomes, failures and pull requests as the execution progresses.

**Independent Test**: Record execution facts for an artifact, open it in the app, and compare the displayed progress to those facts.

**Acceptance Scenarios**:

1. **Given** an artifact with execution events, **When** a person opens it, **Then** the app shows the runs, steps, outcomes, failures and pull requests supported by those events.
2. **Given** an open artifact, **When** a permitted execution event is recorded, **Then** the app can show the updated progress without reopening the artifact.
3. **Given** an artifact without execution events, **When** a person opens it, **Then** the app shows an empty execution state rather than a fabricated run.

### User Story 2 - Build another client (Priority: P1)

A company building its own app reads the permitted events of one artifact through the authenticated Studio API and decides how to present them.

**Independent Test**: Read events for one artifact as an authenticated client, including permitted and prohibited types and events for another artifact.

**Acceptance Scenarios**:

1. **Given** events of permitted and prohibited types for two artifacts, **When** a signed-in client reads one artifact's events, **Then** it receives only permitted events of that artifact in recorded order.
2. **Given** no valid session, **When** a client requests events, **Then** Studio refuses the request without returning event data.
3. **Given** an unknown artifact, **When** a signed-in client requests its events, **Then** Studio reports it does not exist.

### Edge Cases

- Multiple execution runs and repeated step starts must remain distinguishable.
- Disconnection and reconnection must not silently lose committed permitted events.
- Event data must not expose content hashes; failure text and other fields need explicit exposure review.

## Requirements

### Functional Requirements

- **FR-001**: Studio MUST provide authenticated access to permitted events for exactly one existing artifact.
- **FR-002**: Studio MUST maintain the permitted event types in one place and exclude all other types.
- **FR-003**: Clients MUST be able to reconstruct the ordered history and follow subsequent events without silently missing events on reconnect.
- **FR-004**: The reference app MUST derive execution progress from those events, including runs, steps, outcomes, failures and pull requests when present.
- **FR-005**: An API response MUST NOT include a content hash.
- **FR-006**: The permitted types MUST include the nine existing Orchestrator execution and pull-request facts and existing Studio facts for versions, reactions, steps and flow runs.
- **FR-007**: Studio MUST provide both a read of the permitted events and a stream of the same events from a client-supplied position.
- **FR-008**: Each exposed event MUST contain only information selected for clients, not internal session file names or an unfiltered internal envelope.
- **FR-009**: The reference app MUST present an artifact timeline from the same events, including existing Studio events.
- **FR-010**: Client events MUST exclude free-text failure reasons, inputs, comments, version and file contents.

### Key Entities

- **Artifact**: The piece of work whose events are requested.
- **Event**: An immutable recorded fact associated with an artifact, with a type and data.
- **Execution run**: An execution on an artifact, with steps, outcomes and possibly pull requests.

## Out of Scope

- Cancelling or rerunning executions.
- New events or changes to the Orchestrator.

## Deployment Context

Studio runs in the company's environment. Its authenticated API is available to the reference app and other company clients; all signed-in people can see every artifact under the existing access model.

## Critical Invariants

- **CI-001**: Unauthenticated clients receive no event data, and a request never returns another artifact's events or a prohibited type (FR-001, FR-002).
- **CI-002**: API answers never expose content hashes (FR-005).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Deterministic tests prove authorized event access, ordering, and rejection of unauthenticated requests, prohibited types and other artifacts.
- **SC-002**: Deterministic tests show execution states, failure and pull request information derived from representative event histories.
- **SC-003**: A reconnect test shows that events committed across a disconnect are not silently missed.

## Assumptions

- Studio's existing authentication and artifact visibility apply.
- Existing Orchestrator facts are the source; no new producer behavior is needed.
