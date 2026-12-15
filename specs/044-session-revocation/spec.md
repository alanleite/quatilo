# Feature Specification: Session revocation

**Feature Directory**: `specs/044-session-revocation`

**Created**: 2026-12-12

**Status**: Implemented

**Input**: Stop access and already open streams when a Studio session ends.

## Clarifications

### Session 2026-12-12

- Q: Is checking validity immediately before each message and on idle polls
  sufficient despite the non-atomic window before enqueue? → A: Yes; that
  window is accepted, without a new protocol.

## User Scenarios & Testing

### User Story 1 - End access (Priority: P1)

A person signs out or an operator changes their password, so the ended session
can no longer access Studio or receive changes through an open connection.

**Why this priority**: Ended sessions must not keep access.

**Independent Test**: Open each supported stream, end the session, and verify
that the stream closes without further signals and the next request is refused.

**Acceptance Scenarios**:

1. **Given** a signed-in person with open streams, **When** the person signs
   out, **Then** the token is revoked, each stream closes, and another request
   using that token is unauthenticated.
2. **Given** a signed-in person with open streams, **When** an operator changes
   their password, **Then** all their sessions end, their streams close, and
   their tokens are refused.
3. **Given** an open stream, **When** its token expires or is revoked, **Then**
  the stream closes when its check observes invalidity and the next request
  using that token is unauthenticated.
4. **Given** a session is valid, **When** the artifact changes, **Then** its
   streams continue to deliver the expected signals.

### User Story 2 - Return to sign-in (Priority: P2)

The Studio web app returns a person to sign-in when their session is invalid.

**Why this priority**: A person should not be left in a stale signed-in view.

**Independent Test**: End a web session while its connection is open and verify
that the app returns to sign-in.

**Acceptance Scenarios**:

1. **Given** a signed-in web client, **When** its session becomes invalid,
   **Then** it clears the session and presents sign-in.
2. **Given** a temporary connection failure with a valid session, **When** the
   client reconnects, **Then** it does not mistake the failure for sign-out.

### Edge Cases

- A different person's valid sessions remain usable after revocation.
- A disconnected client releases its stream.
- A failed session validation must not permit a signal to be sent.

## Requirements

### Functional Requirements

- **FR-001**: Studio MUST validate the token for each authenticated request.
- **FR-002**: Signing out MUST revoke the current token in Studio.
- **FR-003**: Each already open authenticated stream MUST close when its
  validity check observes token expiration or revocation, without another message.
- **FR-004**: Changing a password MUST end all sessions of that account.
- **FR-005**: The Studio web app MUST return to sign-in when its session is
  invalid, including when it detects invalidity after a stream closes.
- **FR-006**: Valid sessions MUST retain existing request and stream behavior.
- **FR-007**: Tests MUST cover each supported invalidation path against each
  authenticated stream, the next request, and the valid-session path.

### Key Entities

- **Studio authentication session**: A token belonging to a person, with an
  expiration and validity; distinct from a Runner agent session.
- **Stream**: An authenticated ongoing connection for updates or activity.

## Out of Scope

- New authentication providers or account management beyond session sign-out.

## Deployment Context

- Studio and its reference web client run in a company's environment; people
  and clients reach Studio through its authenticated API.

## Critical Invariants

- **CI-001**: A stream cannot send a message after its immediately preceding
  validity check observes an ended session (FR-003).
- **CI-002**: Sign-out invalidates the server-side token (FR-002).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Every supported invalidation path closes each stream without
  another message after the check observes invalidity, and the next request
  is refused as unauthenticated.
- **SC-002**: A valid session continues to receive changes on both streams.
- **SC-003**: An invalid web session returns to sign-in.

## Assumptions

- The two current authenticated streams are updates and artifact activity.
- Token expiration and password change remain supported invalidation paths.
