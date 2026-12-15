# Feature Specification: Readable artifact activity

**Feature Directory**: `specs/024-studio-readable-activity`

**Created**: 2026-12-09

**Status**: Implemented

**Input**: Make the local app's existing artifact events readable without changing the API.

## User Scenarios & Testing

### User Story 1 - Follow execution (Priority: P1)

A person opens an artifact and can understand its executions and their current steps.

**Why this priority**: Raw identifiers and timestamps obscure progress.

**Independent Test**: Present representative events for multiple executions and check the displayed state.

**Acceptance Scenarios**:

1. **Given** execution events, **When** the artifact is open, **Then** each run is identified by its name, with a short identifier where needed, and its steps show current state and attempt.
2. **Given** a failure or pull-request update or merge, **When** the corresponding event exists, **Then** the category or pull request and safe link are shown.
3. **Given** a new event arrives, **When** the open app receives it, **Then** the displayed progress updates.

### User Story 2 - Understand the artifact history (Priority: P1)

A person reads the artifact's activity grouped by flow and step, with the person and action where available.

**Why this priority**: A readable history explains the work without interpreting raw events.

**Independent Test**: Present flow and step events and inspect their grouping, actions and times.

**Acceptance Scenarios**:

1. **Given** events across flows and steps, **When** the history is shown, **Then** entries are grouped by their available context, with readable absolute and relative times.
2. **Given** missing context or no events, **When** the history is shown, **Then** the app does not invent data and retains the empty and connection states.

### Edge Cases

- Distinct executions and attempts remain distinguishable.
- Missing or malformed optional data and unsafe links do not break the panel or fabricate a result.
- Existing stream reconnection and event ordering remain intact.

## Requirements

### Functional Requirements

- **FR-001**: The Studio web app MUST derive execution summaries and current step states from the existing artifact event history and stream.
- **FR-002**: It MUST show execution names, short identifiers when useful, step attempts, failure categories and pull-request updates and merges when present.
- **FR-003**: It MUST group the artifact timeline by available flow and step, display people and actions when present, and show readable absolute and relative times.
- **FR-004**: It MUST retain event information without inventing missing data and preserve empty, loading and connection states.
- **FR-005**: It MUST render only safe web links for pull requests.

### Key Entities

- **Artifact event**: An existing fact in an artifact's ordered history.
- **Execution run**: An execution with steps, attempts and optional pull-request events.

## Out of Scope

- API routes, event types or fields; execution cancellation or retry.
- New product capabilities or a general layout redesign.

## Deployment Context

The reference Studio web app runs in a company's environment and presents events available through its authenticated Studio API to signed-in people.

## Critical Invariants

None: this is a read-only presentation change and introduces no new effect or access boundary.

## Success Criteria

### Measurable Outcomes

- **SC-001**: Deterministic tests cover distinct runs, attempts, state transitions, failures, links and absent data.
- **SC-002**: Deterministic tests cover history grouping, people, actions and readable times.
- **SC-003**: Desktop and mobile captures demonstrate the panel with representative existing events.

## Assumptions

- Existing Studio authentication, event projection and stream semantics apply.
- Missing information is not inferred; limitations are recorded in the pull request.
