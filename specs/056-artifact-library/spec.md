# Feature Specification: Artifact file library

**Feature Directory**: `specs/056-artifact-library`

**Created**: 2026-12-14

**Status**: Implemented

**Input**: A first functional delivery of the approved artifact file library: people attach, download, consider and disregard files, with limits, history, permissions and approval bound to the considered contents. Studio exposes it through its API and web app.

## Clarifications

### Session 2026-12-14

- Q: What happens when an execution starts after a step approves library files but passing those files to the execution is not yet built? → A: This delivery passes the approved considered contents, identified by hash, to the execution. The web app clearly says near the library that AI rounds do not yet read these files.
- Q: When identical content is attached with a different name or a different declared type, which name and type should people see? → A: The file keeps its first name, its actual content is validated for type, reattachment only reconsiders the existing content, and the reattachment remains in history.

## User Scenarios & Testing

### User Story 1 - Share a reference (Priority: P1)

A person adds a reference to an artifact and colleagues can find and download it.

**Why this priority**: It gives people shared material on the work itself.

**Independent Test**: Attach a supported file, sign in as another person, list it and download the original bytes.

**Acceptance Scenarios**:

1. **Given** a visible, unarchived artifact, **When** a person attaches a supported file, **Then** it appears considered in the artifact's library and its original content can be downloaded by another person who can see the artifact.
2. **Given** a person is about to attach a file, **When** the upload is offered, **Then** the interface warns that colleagues and AI models receive it.
3. **Given** an attached file, **When** another person attaches identical content under a different name or declared type, **Then** no duplicate appears, the file keeps its first name, its actual content is validated, the existing file is considered and the reattachment appears in history.
4. **Given** an unsupported or oversized file or a full library, **When** a person attaches it, **Then** the operation is refused with a clear reason and no file is partially attached.
5. **Given** an archived artifact, **When** a person reads its library, **Then** the files remain readable; attaching or changing them is refused until it is unarchived.

### User Story 2 - Choose material and see history (Priority: P1)

A person changes which library files are considered and sees who made each choice.

**Why this priority**: The artifact can retain evidence without using every file in each decision.

**Independent Test**: Two people alternate a file between considered and disregarded, then read its state and history.

**Acceptance Scenarios**:

1. **Given** a considered file, **When** a person disregards it, **Then** it remains readable in the library but is no longer considered.
2. **Given** a disregarded file, **When** a person considers it or reattaches the same content, **Then** the original file is considered again without consuming library space twice.
3. **Given** an operation would make more than 20 files considered, **When** it is requested, **Then** it is refused with a reason and the selection is unchanged.
4. **Given** a selection change, **When** a person reads history, **Then** it identifies the person, file, action, time and current step version when one exists.
5. **Given** an already considered or already disregarded file, **When** its existing state is requested again, **Then** nothing changes and no selection-change event is recorded.

### User Story 3 - Approve exact material (Priority: P1)

People approve a version together with the considered files they saw, without silently counting reactions made against different material.

**Why this priority**: People must know exactly what their approval covers.

**Independent Test**: Two people review a version; change the selection between their reactions and verify that both must react again before the step can finish.

**Acceptance Scenarios**:

1. **Given** an open version and considered files, **When** a person reacts, **Then** the recorded reaction identifies the exact version and the considered contents by hash.
2. **Given** reactions on an open step, **When** the considered selection changes, **Then** earlier reactions stop counting, remain in history and people must react again, even if the selection is restored.
3. **Given** a person reacts based on an outdated selection, **When** the server processes that reaction, **Then** it refuses the stale reaction without finishing the step.
4. **Given** an approved and finished step, **When** the library selection later changes, **Then** the finished step and its approved contents do not change.
5. **Given** a selection change and a reaction race, **When** both are processed, **Then** the result corresponds to one order and no approval counts against a different selection.
6. **Given** an execution starts with a finished step, **When** its sessions receive the step's files, **Then** they receive the exact considered contents approved with that step, even if the library selection has since changed.
7. **Given** a person views the library, **When** the first delivery is in use, **Then** the interface clearly says nearby that AI rounds do not yet read these files.

### Edge Cases

- Simultaneous uploads or state changes cannot exceed limits or duplicate the same content within an artifact.
- A lost response, retry, interrupted upload or storage failure does not create a partial attachment or duplicate history.
- A library file with the same content and a different name remains the same file and keeps its first name; a reattachment is recorded even when its selection state is unchanged.
- No signed-out or unauthorized caller can read or change another artifact's files by guessing an identifier.
- Any write to an archived artifact is refused; the existing artifact data survives upgrade.
- The API and web app show a clear state for empty libraries, refusals and stale reactions.
- A full 100 MB library cannot be made smaller by disregarding files.

## Requirements

### Functional Requirements

- **FR-001**: Studio MUST let every authenticated person who can see an artifact attach, list, download, consider and disregard its library files; the Studio web app MUST offer these operations through the same public interface.
- **FR-002**: The library MUST permanently retain attached contents and history, including when a file is disregarded or the artifact is archived.
- **FR-003**: Studio MUST identify library contents by hash, store each distinct content once per artifact library, retain its first name, validate its actual content type, and reconsider an existing file when identical content is reattached.
- **FR-004**: Studio MUST accept plain text, Markdown, JSON, PDF, PNG and JPEG files up to 10 MB each, at most 20 considered files and 100 MB of distinct library contents per artifact, including disregarded files; an operation exceeding a limit MUST be refused without a partial change.
- **FR-005**: Studio MUST record each successful attachment and actual consideration change with file identity, actor, time and current step and version when present, and make that history available to authorized people.
- **FR-006**: Every reaction MUST identify the version and exact considered content hashes; changing the selection MUST invalidate earlier reactions for the open step while preserving their history, and a stale selection MUST not be accepted.
- **FR-007**: Studio MUST serialize conflicting library changes, quota checks, reactions and step completion so no concurrent action exceeds a limit or counts an approval for a different selection.
- **FR-008**: The web app MUST warn before upload that colleagues and AI models receive the file, show the library and its selection and history, clearly state near it that AI rounds do not yet read the files, and explain errors and invalidated reactions.
- **FR-009**: The first delivery MUST preserve existing artifacts, versions, approvals and content through an upgrade and MUST enforce existing archived-artifact restrictions.
- **FR-010**: Only people may change the state of an existing library file; hashes remain internal and are not disclosed in public responses.
- **FR-011**: Only approved work may reach an execution. The Orchestrator MUST verify and deliver the exact considered contents approved with each finished step, identified by hash, even after the current library selection changes; changing that selection MUST NOT alter the finished step.

### Key Entities

- **Artifact file**: A permanently retained, content-identified file with a considered or disregarded state.
- **Selection revision**: The exact considered contents at a moment, associated with reactions and changed only by an actual selection change.
- **Library history**: An immutable record of who attached or changed a file's state, when and in the context of which step and version.

## Out of Scope

- Supplying considered files to AI rounds and recording their generation snapshot.
- Automatically admitting files produced by AI rounds to the library.
- Deleting library files or implementing a retention policy.
- Changes to approved historical versions or approvals.

## Deployment Context

- Studio and its web app serve authenticated company users; the Orchestrator and Runner coordinate through company infrastructure. Existing integrations use Studio's public API.

## Critical Invariants

- **CI-001**: A reaction never counts for a different considered selection than the one the person saw, including under concurrent changes (FR-006, FR-007).
- **CI-002**: Existing data and historical approvals survive upgrade unchanged (FR-009).
- **CI-003**: An unauthorized person cannot obtain or modify an artifact's library file (FR-001, FR-010).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Deterministic scenarios exercise attachment, download, state changes, duplicate content, all type and size boundaries, history, archive and refused unauthorized requests.
- **SC-002**: Tests demonstrate reaction invalidation, stale and concurrent reactions, unchanged historical approval, and execution receiving the exact contents approved, not a later selection.
- **SC-003**: A preserved-data upgrade and concurrent quota checks are exercised against disposable infrastructure, including a failure path.
- **SC-004**: The web app exposes the complete first-delivery journey and explains its failures.

## Assumptions

- Existing accounts and artifact visibility rules apply.
- The first delivery does not claim that a model receives library files; the upload warning describes the approved eventual design.
