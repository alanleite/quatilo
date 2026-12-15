# Feature Specification: Dashboard executions and launches

**Feature Directory**: `specs/942-dashboard-launches`

**Created**: 2026-12-15

**Status**: Implemented; the pull request waits for the maintainer's review

**Input**: The dashboard polish request recorded in `specs/940-dashboard-navigation/spec.md`: stopped executions and Resolved; launches (approved `rollout.json`, stages, checks, protections, the queue per area, A/B, decision). Also, from the lead on the maintainer's behalf after #149: say in the artifact list's header that search covers the newest 200 artifacts, and write "1 file", not "1 files". Plugins and capabilities are not in the database (the Orchestrator keeps them in memory, read from the workspace) and come with the installation view, spec 943.

## Clarifications

- Q: One tab or two? → A: Two, Executions and Launches, after Artifacts: `1` Runs, `2` Artifacts, `3` Executions, `4` Launches, `5` Tables.
- Q: What is Resolved? → A: As `docs/architecture/studio.md` and the Orchestrator store it: a run stopped by a partial or unknown merge, or held at the rollout gate, that a person resolved is cancelled with its stop kind kept. The dashboard derives it; nothing stores the word.
- Q: Where does the approved rollout come from? → A: The execution's frozen `document.rollout` (spec and rollout hashes, both viewable) and the parsed policy the launch keeps in `document.policy`.
- Q: Live? → A: Read when the view opens, as the Artifacts view; the board's stamp also follows these tables.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See executions that wait for a person (Priority: P1)

A person opens Executions and sees, first, the executions stopped for a person and the rollout holds, with why; then the going, Resolved, cancelled and finished ones. A row opens to its steps, pull requests, facts and the resolution asked: pending, refused with the reason, or accepted.

**Independent Test**: `executionView` domain tests for each kind and resolution state; the contract reads executions and their facts back on the fake and on PostgreSQL.

### User Story 2 - Follow a launch (Priority: P1)

A person opens Launches and sees each launch going: its stage along the path, its reason and pending action, its place among the launches waiting in its area and the launch holding it, its A/B comparison, its protection checks with each reading against its limit, its effects, the decisions people asked for with the answer, and the approved rollout.

**Independent Test**: `launchesView` domain tests; the contract reads launches, launch facts and decisions back.

### Edge Cases

- A user without Studio's grant still sees executions and launches, without artifact titles.
- A missing launch facts table is a problem in the Launches view; Executions still reads.
- A comparison that is unavailable shows its reason.

## Requirements *(mandatory)*

- **FR-001**: `DevDatabase` MUST read executions (newest 200 by start, with the facts about them, newest 1000) and launches (newest 200 by admission, their facts, newest 2000, and the newest 500 decision requests).
- **FR-002**: Every document and payload MUST be masked before it leaves the server.
- **FR-003**: The views MUST derive waiting for a person, rollout hold, Resolved, resolution state, queue place and breaches as `apps/dashboard/AGENTS.md` states.
- **FR-004**: The board's stamp MUST change with executions, launches and launch facts.
- **FR-005**: The artifact list MUST say when search covers only its newest rows, and counts MUST use the singular for one.

## Out of Scope *(mandatory)*

- Acting on an execution or a launch (resolving, deciding, rechecking).
- Plugins and capabilities: spec 943.
- Readable sentences for the Orchestrator's facts in the events table.

## Deployment Context *(mandatory)*

A developer and operator tool on one machine, bound to loopback by default, no login, never on the internet; one dashboard per database.

## Critical Invariants *(mandatory)*

- The dashboard never writes.
- Every stored text leaves the server masked.

## Success Criteria *(mandatory)*

- **SC-001**: The contract reads the Orchestrator's rows back on the fake and on PostgreSQL.
- **SC-002**: Domain and app tests cover every execution kind, resolution state, queue place, breach and masking.
- **SC-003**: Screenshots of Executions, an opened stopped execution, Launches and the artifact list header, reviewed.
- **SC-004**: `bun run check` passes.
