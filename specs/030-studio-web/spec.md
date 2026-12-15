# Feature Specification: Studio work and execution views

**Feature Directory**: `specs/030-studio-web`

**Created**: 2026-12-09

**Status**: Implemented

**Input**: Evolve the Studio web app using the approved home, change, and execution mockups, with existing Studio API data and workspace-agnostic navigation.

## User Scenarios & Testing

### User Story 1 - Find work needing attention (Priority: P1)

A person sees open work needing their input or reaction and work in progress, without depending on a specific company's flow names.

**Independent Test**: Given artifacts across differently named flows with open inputs, allowed approvals, review waits, and running work, render Home and verify each appropriate group and link.

**Acceptance Scenarios**:

1. **Given** an open step with inputs or an allowed approval, **When** the person opens Home, **Then** the work and its action appear under waiting for them and open the corresponding step.
2. **Given** an execution whose latest review-wait event indicates a wait, **When** the person opens Home, **Then** its artifact appears as waiting for review; a later end of wait or terminal execution does not appear as waiting.
3. **Given** a running flow or execution, **When** the person opens Home, **Then** its artifact appears under ongoing work with its current known state, also appearing under waiting when it needs attention.

### User Story 2 - Work on a change (Priority: P2)

A person opens an artifact, follows its flow steps and versions, reads its content and history, fills inputs and takes only actions Studio allows on the selected version.

**Independent Test**: Render an artifact and its steps with inputs, versions, history, and different allowed actions; exercise saves and reactions including a stale-version refusal.

**Acceptance Scenarios**:

1. **Given** a step with an open version and inputs, **When** the person writes and submits answers, **Then** Studio receives those answers and the permitted request for revision on that version.
2. **Given** a step with approval or revision allowed, **When** the person chooses the action, **Then** Studio receives the selected action for the displayed version and its refusal is shown if the version is stale.
3. **Given** previous versions and recorded history, **When** the person opens them, **Then** their content and history remain distinguishable from the current version.

### User Story 3 - Follow execution and pull requests (Priority: P3)

A person follows execution steps, attempts, returns and pull-request state using recorded artifact activity.

**Independent Test**: Render an activity sequence with several steps, a return, a review wait and a merge, then verify its visible details and link.

**Acceptance Scenarios**:

1. **Given** execution activity, **When** the person views it, **Then** each step's status, step-specific attempt count and returns reflect the recorded activity rather than treating a run-wide sequence number as a per-step attempt.
2. **Given** a pull-request URL and review or merge events, **When** the person views execution, **Then** the safe link and known state are shown; an absent event never implies an approval or merge.

### Edge Cases

- Empty workspace, absent versions, missing activity, unavailable or refused reads and partial activity are shown without inventing state; failures remain visible.
- Unknown fields remain visible; a different workspace's valid flows remain navigable without hard-coded flow, step or field names.
- An action refused because its version changed is not reported as successful; the user can reload and decide again.
- An execution whose activity cannot identify a pull request or run is not assigned to one by guesswork.
- A review wait ending is not represented as proof of approval.

## Requirements

### Functional Requirements

- **FR-001**: The Studio web app MUST provide Home, change and execution experiences following the approved visual direction, mockups kept outside the repository, in light and dark themes and on narrow and wide screens.
- **FR-002**: Home MUST group actionable open steps and recorded review waits separately from ongoing work, linking each to the corresponding work; it MUST distinguish unavailable data from an empty result.
- **FR-003**: The change view MUST expose the artifact's flow steps, versions, fields, inputs, available actions and history, including the ability to submit inputs, request revision, approve, and inspect older versions as supported by Studio.
- **FR-004**: Actions MUST use the version shown, respect Studio's allowed actions, and show refusals rather than claiming success.
- **FR-005**: Execution views MUST show recorded steps, outcomes, returns, review waits, HTTP(S)-only pull-request links and merges where available, and MUST NOT infer missing facts.
- **FR-006**: Attempt labels MUST count starts of the same execution step within its execution, rather than label the global execution start sequence as a step attempt; activity without enough evidence MUST NOT be misrepresented.
- **FR-007**: Navigation and classification MUST work from workspace flows and returned step data without embedding specific flow, step or field identifiers in code.
- **FR-008**: Existing authentication, artifact operations, available flow navigation and Studio API access remain usable; no direct database access is introduced.
- **FR-009**: Component and domain tests MUST cover successful and failure states, and screenshots of all three experiences MUST be reviewed in both themes at 1440 and 390 pixel widths.

### Key Entities

- **Artifact**: a piece of work, its flow runs and recorded activity.
- **Flow step and version**: a workspace-defined decision and its immutable content, inputs, actions and history.
- **Execution and activity**: recorded progress, returns and pull-request events attached to an artifact.

## Out of Scope

- New API routes, event types, code-host integrations, or production and staging changes.
- Inventing failure reasons, check results, reviewer identities or GitHub approval results not supplied by the API.

## Deployment Context

- The optional Studio web reference client serves authenticated workspace members, including Quatilo Prod; a company may copy and customize it. It uses Studio's existing API.

## Critical Invariants

- **CI-001**: A reaction is sent only as an action Studio permits on the version the person saw, and a stale refusal never becomes success (FR-004).
- **CI-002**: Missing activity never becomes an asserted approval or merge (FR-005).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Deterministic tests demonstrate all three journeys, workspace-independent flows, partial reads, stale actions and absent events.
- **SC-002**: Tests distinguish repeated attempts of a single step from consecutive first attempts of different steps.
- **SC-003**: All three experiences are captured and visually reviewed in two themes at both requested widths.

## Assumptions

- Existing Studio authentication and server-side authorization remain authoritative.
- Mockup data is illustrative; the workspace owns the names and content it supplies.
- Execution step starts, returns and merge use the meanings in [Orchestrator](../../docs/architecture/orchestrator.md).
