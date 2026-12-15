# Feature Specification: Resolve held rollout executions

**Feature Directory**: `specs/096-rollout-resolution`  
**Created**: 2026-12-15  
**Status**: Ready for implementation  
**Input**: A pilot execution stopped because its rollout resources could not be checked. The artifact could not be archived, and Studio offered no resolution action for the hold.

## User Scenarios & Testing

### User Story 1 - Close a held execution (Priority: P1)

An engineer with a restart role uses **Resolved** in Studio to end an execution held at the rollout gate and free the artifact.

**Why this priority**: The artifact must have an exit when the configuration cannot be fixed or a pull request was merged outside the execution.

**Independent Test**: Hold an execution on the pre-merge resource check, submit a resolution note, and observe the acknowledged resolution and successful archive.

**Acceptance Scenarios**:

1. **Given** a missing resource check configuration or a pull request merged externally without checked intent, **when** a person with a restart role records a nonblank resolution note, **then** Studio shows the request awaiting acknowledgement, and the acknowledgement clears the pending item and releases the artifact without merging, launching or resuming the execution. The stop and note remain in history.
2. **Given** a held execution, **when** a person without a restart role attempts to resolve it, or the current execution definition no longer grants the recorded role at acknowledgement, **then** the unauthorized attempt cannot release the artifact.
3. **Given** a resource hold, **when** fresh valid evidence clears it before resolution is acknowledged, **then** the execution can continue normally and a stale request cannot close it or a later hold on that run.

### Edge Cases

- Executions already held before an upgrade remain resolvable; no new stop must occur.
- Duplicate requests are refused while one awaits acknowledgement; replaying the same request has no extra effect.
- Ordinary partial and unknown merge resolutions continue to work. Work independent of the resolved execution can still block archive.

## Requirements

### Functional Requirements

- **FR-001**: Studio MUST offer its existing resolution action for both kinds of rollout hold using the same person, restart-role and note rules as manual merge resolution.
- **FR-002**: The Orchestrator MUST acknowledge a resolution only for the current hold, after checking the existing identity and role rules. It MUST close the run without any code-host merge or launch admission from the resolution, leaving the stop and request in history.
- **FR-003**: Studio MUST release the artifact from that run only after acknowledgement, using the existing archive and restart rules. Rejection MUST allow a new request if the current run is still resolvable.
- **FR-004**: The Orchestrator MUST preserve automatic resource recovery while a hold is unresolved; evidence received after resolution MUST NOT reactivate the closed run.

### Key Entities

- **Rollout hold**: The current execution stop for a missing resource check or an external merge without checked intent.
- **Resolution**: A human request with a note, acknowledged or rejected by the Orchestrator.

## Out of Scope

- Cancelling other active runs, reverting an external or partial merge, and modifying launch protection or approval.

## Deployment Context

- A company's Studio and Orchestrator share the environment's data; only an authorized Studio account can request a resolution. Tests use a simulated code host and disposable PostgreSQL.

## Critical Invariants

- **CI-001**: Resolution of a rollout hold cannot itself merge or admit launch, and a stale request cannot close a different hold (FR-002, FR-004).

## Success Criteria

### Measurable Outcomes

- **SC-001**: A rollout blocked on missing configuration can be archived after an acknowledged resolution, with the stopped filter and history reflecting the change.
- **SC-002**: Checked evidence can clear a hold without a resolution; a late request or a later valid observation cannot undo the state transition that already won.

## Assumptions

- Clarified with the lead: reuse the existing manual merge resolution action and keep automatic resumption on fresh evidence until acknowledgement.
