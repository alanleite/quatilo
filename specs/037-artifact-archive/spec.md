# Feature Specification: Archive an artifact

**Feature Directory**: `specs/037-artifact-archive`

**Created**: 2026-12-10

**Status**: Implemented

**Input**: People need to take finished or abandoned artifacts out of the default list without losing anything they hold, and to bring them back.

## User Scenarios & Testing

### User Story 1 - Archive an artifact and bring it back (Priority: P1)

Any signed-in person opens an artifact with no flow run going and chooses "Archive". The artifact leaves the default list and shows in the archived view, which a quiet "Archived artifacts" link at the end of the list opens. Choosing "Unarchive" there or on the artifact's page brings it back as it was.

**Why this priority**: Without it, the list grows with every artifact ever started and the work going on is hard to find.

**Independent Test**: Archive an artifact with no flow run going, see it leave the default list and appear in the archived one, unarchive it, and see it back with the same versions, files and approvals.

**Acceptance Scenarios**:

1. **Given** an artifact with no flow run going, **When** any person archives it, **Then** it leaves the default list and shows in the archived view.
2. **Given** an artifact with a flow run going, **When** a person archives it, **Then** Studio refuses with `flow-run-going`, the page says it can be archived once the flow run finishes, and it stays in the default list.
3. **Given** an archived artifact, **When** any person unarchives it, **Then** it returns to the default list with identical versions, files and approvals.
4. **Given** an archived artifact, **When** a person opens its link, **Then** it opens and shows the "Archived" banner with who archived it and when.
5. **Given** people with different roles, **When** each archives or unarchives, **Then** each succeeds.
6. **Given** an archive and an unarchive, **When** a person reads the artifact's activity, **Then** each names the person and time.

### Edge Cases

- Archiving an archived artifact answers `artifact-archived`; unarchiving an active one answers `artifact-not-archived`.
- A flow run never starts on an archived artifact: the start answers `artifact-archived`, and the artifact page offers no flow.
- An archive and a flow-run start at the same moment: Studio holds the artifact's row for both, so only one succeeds.

## Requirements

### Functional Requirements

- **FR-001**: Studio MUST let any signed-in person archive an artifact with no flow run going, and unarchive an archived one, with no role rule.
- **FR-002**: Studio MUST refuse archiving while a flow run is going (`flow-run-going`, 409), archiving an archived artifact (`artifact-archived`, 409) and unarchiving an active one (`artifact-not-archived`, 409).
- **FR-003**: Studio MUST refuse to start a flow run on an archived artifact (`artifact-archived`, 409).
- **FR-004**: `GET /artifacts` MUST leave archived artifacts out; `GET /artifacts?archived=true` MUST list only them; `GET /artifacts/{id}` MUST answer an archived artifact with `archived`, `archivedAt` and `archivedBy`.
- **FR-005**: Studio MUST keep who archived the artifact and when on its row, and record `artifact.archived` and `artifact.unarchived` facts with the person as actor.
- **FR-006**: Archiving and unarchiving MUST change nothing else the artifact holds.
- **FR-007**: The web app MUST offer "Archive" with the refusal explained, an "Archived" banner with "Unarchive", and a quiet "Archived artifacts" link at the end of the list opening the archived view, where each can be unarchived.

## Out of Scope

- Deleting an artifact.
- Archiving automatically after a time without activity.
- Permission rules by role.

## Contracts

- [The Studio API](./contracts/api.md).
- The facts `artifact.archived` and `artifact.unarchived`, in `packages/contracts`.

## Success Criteria

- **SC-001**: Domain tests cover the refusal with and without a flow run going and both transitions; application tests cover the default and archived lists, the facts and the refused start.
- **SC-002**: A PostgreSQL test proves an archive and a start racing on one artifact never both succeed.
- **SC-003**: Studio web tests cover the action, its refusal, the banner and the archived view.
