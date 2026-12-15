# Feature Specification: Execution files

**Feature Directory**: `specs/033-execution-files`

**Created**: 2026-12-09

**Status**: Implemented

## User Scenarios & Testing

### User Story 1 - Files follow an execution (Priority: P1)

A harness engineer writes skills that exchange files between sessions in an execution, including when a step is sent back.

**Independent Test**: Complete session steps with files, return to an earlier step, and inspect each subsequent request.

**Acceptance Scenarios**:

1. **Given** a session completes with output files, **When** the next session starts, **Then** it receives all those files at distinct paths.
2. **Given** a session reports failure and sends the run back, **When** the earlier step starts again, **Then** it receives all files from previous completed sessions, including the failure's files.
3. **Given** a run was cancelled, **When** a new run starts on the same artifact, **Then** it receives none of the earlier run's files.

### Edge Cases

- A failed Runner attempt contributes no files; missing or malformed outcome remains a failure.
- Equal paths from different step starts remain distinct; `outcome.json` is included.
- An empty output, a duplicate or late fact and a process restart do not invent or duplicate files.
- Missing content is not silently treated as an empty file.

## Requirements

### Functional Requirements

- **FR-001**: The Orchestrator MUST retain every output file of each completed session work item for its execution run, regardless of the step outcome.
- **FR-002**: Each later session MUST receive all earlier files read-only, with step, run-wide start ordinal and original path distinguishing them.
- **FR-003**: A new execution run MUST start without files from any other run, even on the same artifact.
- **FR-004**: The platform MUST treat output files generically, including `outcome.json`; workspace skills decide their meaning.
- **FR-005**: Failed Runner attempts MUST NOT contribute files; only the current work item's completed output is passed on.
- **FR-006**: No new per-step file configuration or size limit is imposed.

### Key Entities

- **Execution run**: an isolated sequence of step starts and their output file references.
- **Output file**: its original path, content hash and size, identified by the step start that produced it.

## Out of Scope

- Showing execution files in Studio Web or adding per-step configuration.
- Changing workspace skills or implementing content cleanup.

## Deployment Context

- Quatilo components run in the company's environment; session containers receive only their own execution's inputs.

## Critical Invariants

- **CI-001**: Files from one execution run never enter another execution run's session (FR-003).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Deterministic tests prove files survive a forward step and a send-back, including identical names and outcome files.
- **SC-002**: Deterministic tests prove isolation of a new run and refusal to use failed or stale results.

## Assumptions

- The Runner's existing output and input contracts remain unchanged.
