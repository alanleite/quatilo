# Feature Specification: Pilot proof

**Feature Directory**: `specs/066-pilot-proof`

**Created**: 2026-12-14

**Status**: Implemented

**Input**: Prove the Pilot with disposable synthetic tests, document real read-only evidence and correct Status.

## User Scenarios & Testing

### User Story 1 - Reproduce the Pilot proof (Priority: P1)

An engineer runs a documented, disposable proof without real credentials, paid models or production systems.

**Independent Test**: Run the documented command on a machine with the stated prerequisites and inspect the individual results and cleanup.

**Acceptance Scenarios**:

1. **Given** a fresh workspace, data folder and exclusive ports, **When** the operator starts and restarts Quatilo, **Then** its account and artifact survive, sign-out invalidates the token, and a password change rejects the old password and revokes previous tokens.
2. **Given** a configured listener and another flow, **When** a person approves the configured flow, **Then** exactly one execution starts for the approved artifact, while unapproved or unmatched flows start none.
3. **Given** a completed or cancelled execution, **When** an authorized person asks to run it from scratch with a note, **Then** a new execution receives the note and the previous run remains; a person without the role is refused.
4. **Given** synthetic workspace sentinels, **When** a session receives a workspace copy, **Then** `.env` variants, including hard-link and symlink aliases, do not reach it. Until PR #102 enters the base, the affected alias case is an explicit dependency, not a success.
5. **Given** two consecutive session runs, **When** the first writes a temporary marker, **Then** the second does not see it; successful and failed attempts remove their temporary folders.
6. **Given** the separate stopped-execution resolution work has not entered the base, **When** the proof runs, **Then** it explicitly reports that scenario as pending rather than passing it.

### User Story 2 - Separate real evidence from simulation (Priority: P2)

An engineer can find the existing real session and merge evidence, understand its limits and distinguish it from the synthetic proof.

**Independent Test**: Follow the documented, sanitized read-only references to the production backup and the three GitHub pull requests. The published record was later reduced to a summary of what the check found; following the references needs separately authorized access to the private evidence.

**Acceptance Scenarios**:

1. **Given** historical facts and pull request records, **When** inspecting their identifiers and order, **Then** the reader can see which merges and real model session are supported and which connections or provider claims remain unverified.
2. **Given** the release and build status, **When** a reader checks Pilot progress, **Then** the status reflects the observed proof, unresolved work, mockup requirement and the decision to move continuing a branch to Later.

### Edge Cases

- Failed tests or interrupts must not silently leave test processes, containers, volumes or files.
- A real GitHub identity alone does not prove which component performed a merge.
- Failure to access historical evidence must not turn into a claim of success.

## Requirements

### Functional Requirements

- **FR-001**: A documented command MUST run the disposable synthetic proof and report failures and pending dependent scenarios separately.
- **FR-002**: The proof MUST cover the acceptance scenarios of User Story 1 using its own workspace, data, ports and disposable PostgreSQL, with no real provider credentials, no Prod or pilot company writes, and no shared development database.
- **FR-003**: The proof MUST identify which parts use stand-ins and MUST NOT present synthetic provider or code-host results as real integrations.
- **FR-004**: Historical evidence MUST be read-only, sanitized, reproducible from its stated location, and distinguish direct observations from inference. The published record was later reduced to a summary without locations; reproducing it needs separately authorized access to the private evidence.
- **FR-005**: Status MUST distinguish completed, partial and pending scope according to the actual evidence; continuing a branch is Later and the commented HTML mockup remains in Pilot.
- **FR-006**: A stopped execution's resolution scenario MUST be ready to add or run after the separate change reaches main, and explicitly pending until then.

### Key Entities

- **Proof run**: isolated resources, command, results, and cleanup.
- **Historical evidence**: recorded facts and source pull requests with observed scope and limits.

## Out of Scope

- Implementing the stopped-execution resolution or HTML mockup.
- Running a model or changing data in Prod, a pilot company's installation or another real environment.
- Continuing execution from its previous branch.
- Claiming complete network or credential isolation from workspace-copy tests.

## Deployment Context

- The proof runs on a developer machine with Docker, using synthetic data and credentials and isolated local resources. The historical evidence is a read-only production backup and GitHub records.

## Critical Invariants

- **CI-001**: The proof never silently calls a real model or uses a real database (FR-002).

## Success Criteria

### Measurable Outcomes

- **SC-001**: The documented proof command exits successfully only when all available scenarios pass, and prints dependencies in a separate PENDING section, never as passed.
- **SC-002**: Results identify the lifecycle, authorization, listener, workspace and fresh-folder cases and their failure paths.
- **SC-003**: Each status claim has a matching observation or is explicitly pending; real and simulated evidence are identified separately.

## Assumptions

- The existing synthetic test harness blocks external model access and manages disposable databases; the proof may compose and extend its tests.
- Existing historical evidence can establish past operation, not all providers, configurations or future behavior.
