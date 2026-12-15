# Feature Specification: Keep workspace environment files out of sessions

**Feature Directory**: `specs/063-workspace-links`

**Created**: 2026-12-14

**Status**: Implemented

**Input**: Exclude `.env`, `.env.*` and their hard-linked and symbolic-link
aliases from the workspace copy mounted in a session.

## User Scenarios & Testing

### User Story 1 - Keep environment files private (Priority: P1)

An operator keeps environment files in a workspace without exposing them through
aliases in the workspace copy a Runner mounts into a session.

**Independent Test**: Start a disposable session with distinct sentinel content in
root and nested environment files, hard links and symbolic links, and check the
workspace inside the session.

**Acceptance Scenarios**:

1. **Given** a workspace with `.env`, `.env.local` and a nested `.env`,
   **When** the Runner copies it, **Then** the environment files and their
   hard-linked aliases are absent.
2. **Given** a symbolic link to an environment file or folder, **When** the
   Runner copies the workspace, **Then** the link is absent.
3. **Given** an environment file that is a symbolic link and a hard link to its
   target, **When** the Runner copies the workspace, **Then** neither reaches the
   session.
4. **Given** a credentials folder containing an environment file or its alias,
   **When** the Runner prepares a session, **Then** it fails closed.
5. **Given** workspace configuration and skills that are regular files,
   **When** the Runner copies it, **Then** those files remain available.
6. **Given** an environment link whose target is absent, **When** the Runner
   prepares the workspace, **Then** copying fails and no session starts.

### Edge Cases

- An unreadable workspace or dangling named environment link fails the copy.
- Environment files and aliases are detected at any workspace depth.
- A directory named `.env` or `.env.*` is omitted from the workspace copy.

## Requirements

### Functional Requirements

- **FR-001**: The Runner MUST exclude environment entries at every depth, their
  resolved targets and hard links to the same files from its session copy.
- **FR-002**: The Runner MUST exclude symbolic links from its session workspace
  copy, including links to files and folders outside the workspace.
- **FR-003**: The Runner MUST recursively refuse a credentials folder containing
  a named environment entry, a hard link to a workspace environment target, or
  any symbolic link.
- **FR-004**: The Runner MUST preserve ordinary workspace files and leave the
  original workspace unchanged.
- **FR-005**: When it cannot inspect the workspace or credentials, the Runner
  MUST fail the copy rather than start a session with an unchecked copy. A
  named environment link that cannot be resolved fails; other symbolic links
  are omitted without following them.

### Key Entities

- **Environment entry**: a workspace entry named `.env` or `.env.*`, at any
  depth, with case-insensitive matching.
- **Workspace copy**: the read-only copy mounted in an agent session.

## Out of Scope

- Restricting session network access or the separate provider credential mount.
- Detecting copied secret content that is not linked to an environment file.
- Concurrent mutation of the workspace while its copy is being prepared.

## Deployment Context

- The Runner copies a company-controlled workspace on its machine into a
  disposable session folder and mounts it read-only in the session container.

## Critical Invariants

- **CI-001**: A workspace environment file and its hard-linked or symbolic-link
  aliases never reach a session through the workspace copy (FR-001, FR-002).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Root and nested environment sentinels and their aliases are absent
  in both a disk-copy test and a real session-container test.
- **SC-002**: An unreadable source or unsafe credentials folder blocks copying.
- **SC-003**: Regular configuration and skills remain available to the session.

## Assumptions

- The operator does not mutate the workspace during the copy.
- Omitting all symbolic links is preferable to allowing an unchecked alias.
