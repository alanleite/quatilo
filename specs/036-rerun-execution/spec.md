# Feature Specification: Run an execution again from scratch

**Feature Directory**: `specs/036-rerun-execution`

**Created**: 2026-12-10

**Status**: Implemented

**Input**: People need to run again an execution that is not running, whatever its outcome, without losing the record of the earlier one. The first delivery offers running again from scratch; continuing from where the branch stands stays in the design for a later version.

## User Scenarios & Testing

### User Story 1 - Run an ended execution again from scratch (Priority: P1)

A person holding one of the roles an execution names under `restart` opens an artifact whose execution run finished or was cancelled, chooses "Rodar de novo", "do zero", optionally writes a note, and a new execution run starts with a new execution id and the same inputs.

**Why this priority**: When a run fails, needs something it lacked, or the harness improved, people must run it again without editing the database or starting the flow over.

**Independent Test**: Cancel a run, ask to run it again, and verify a new run with a different id, the same artifact, flow run, execution and approved versions, a first session step that prepares the branch from scratch, and the earlier run unchanged.

**Acceptance Scenarios**:

1. **Given** an execution run that finished or was cancelled, whatever its outcome, and a person holding a named role, **When** they open the artifact, **Then** "Rodar de novo" shows on the run, and choosing "do zero" records the request with who asked and starts a new run with a different id and the same inputs, while the earlier run stays as it was.
2. **Given** an execution run that is going, **When** anyone opens the artifact, **Then** no button shows, and a request sent straight to Studio is refused.
3. **Given** a person holding none of the roles the execution names, **When** they open the artifact, **Then** no button shows and Studio says why, and a request sent straight to Studio is refused.
4. **Given** the new run, **When** its first session step starts, **Then** it prepares the artifact's branch from the base, reusing no earlier files or code.

### Edge Cases

- A run stopped for a person, after a partial or unknown merge, holds its artifact: it is not offered and is refused, with the reason, until a person releases it. This narrows "every run that is not running" for safety; the plan records the decision.
- While any run of the artifact is going or stopped, no earlier run of it is offered.
- Two requests at once: Studio may record both, the Orchestrator starts one run, and the second starts nothing and is reported.
- `continue` is part of the design: Studio refuses it with `restart-mode-unavailable` and the web app shows it as not available yet.
- The roles are those the execution names in the workspace now; an execution missing from the workspace cannot run again.

## Requirements

### Functional Requirements

- **FR-001**: Studio MUST answer, for each execution run of an artifact, whether the caller may run it again now and why not.
- **FR-002**: Studio MUST refuse a request for a run that is going or while a run holds the artifact (`execution-run-going`, 409), by a person holding none of the roles the execution names under `restart` (`role-required`, 403), and in the `continue` way (`restart-mode-unavailable`, 409).
- **FR-003**: Studio MUST record an accepted request as the fact `execution-run.restart-requested`, with the person as actor, the roles they held, the run, the way and the note.
- **FR-004**: The Orchestrator MUST check the request again and start a new execution run with a new id, the same artifact and flow run, the execution as the workspace holds it now and the same approved versions, with the cause `restart` naming the earlier run and who asked.
- **FR-005**: The new run's first session step MUST prepare the branch from scratch; its later steps continue it.
- **FR-006**: Every session of a run started again MUST receive the notes of every request on the artifact, in order.
- **FR-007**: The earlier run and its history MUST stay as they were.
- **FR-008**: The artifact's activity MUST show the request with who asked, never the note.

## Out of Scope

- Continuing from where the branch stands, and a run already merged into `main`.
- Editing inputs before running again, scheduling, or running several at once.
- Cancelling an execution run by a person.
- Any permission rule beyond the roles the execution names.

## Contracts

- [The Studio API](./contracts/api.md).
- The facts: `execution-run.restart-requested` from Studio, and the `restart` cause of `execution-run.started` from the Orchestrator, in `packages/contracts`.

## Success Criteria

- **SC-001**: Backend tests cover the state, the role, a new run with a new id, the same inputs and the earlier run kept.
- **SC-002**: Studio web tests cover the button's visibility by state and role, and that continuing is not offered as working.
