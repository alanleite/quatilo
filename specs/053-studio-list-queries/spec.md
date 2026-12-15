# Feature Specification: Studio artifact lists

**Feature Directory**: `specs/053-studio-list-queries`

**Created**: 2026-12-13

**Status**: Implemented

**Input**: Provide company apps with the versioned, bounded artifact lists, filters and collection updates described in Studio's approved architecture, preserving the existing API during migration.

## Clarifications

### Session 2026-12-13

- Q: Which flow runs does the flow filter match and how does the step filter relate? → A: Current or latest flow; a step filter requires a flow.
- Q: What is work needing the signed-in person's action? → A: A human action the person can take now and has not already taken.
- Q: Which changes count as an update? → A: All changes affecting the summary or filters.
- Q: What are the minimum summary fields? → A: ID, title, creator and dates, archive metadata, and current or latest flow and step.
- Q: What order and page size apply? → A: Creation descending, ID tie-breaker, default 50 and maximum 100.
- Q: How is the API version represented? → A: Parallel `/v1` routes, preserving the unversioned API.
- Q: Does this PR migrate Home? → A: No, Home is migrated later.
- Q: Do comments and draft saves count as outstanding action? → A: No; approval, sending a revision, retrying a failure and filling a required input needed to react do.
- Q: Does changing workspace role files update `updatedSince` or signal the collection? → A: No; each fresh list read uses current roles. Signaling role changes is a follow-up.
- Q: How can action filtering reuse domain rules without scanning the whole collection in one request? → A: Read a bounded number of bounded candidate batches, apply the domain rule and allow a short page with a continuation cursor.
- Q: Must a cursor be signed? → A: No; encode position and filters, validate both and authorize each read. Invalid cursors are refused.
- Q: Can a signal already sent or in transit be recalled after token revocation? → A: No; revalidate periodically and before emitting and close when invalidity is detected.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Browse work (Priority: P1)

An app builder obtains a bounded list of summaries and continues through the results without loading artifact histories.

**Why this priority**: Browsing must remain practical as work and its history grow.

**Independent Test**: Populate active and archived artifacts with histories, read successive pages and verify their summaries and continuation.

**Acceptance Scenarios**:

1. **Given** more active artifacts than fit in one page, **When** a signed-in client lists them and follows each cursor, **Then** each unchanged matching artifact appears once in stable order.
2. **Given** both active and archived artifacts, **When** the client selects archived work, **Then** only archived artifacts appear.
3. **Given** an existing client, **When** it uses the existing list operation, **Then** its existing response and archive behavior remain unchanged.

### User Story 2 - Find relevant work (Priority: P2)

An app builder filters work by its flow, current step, whether the signed-in person needs to act, and last update.

**Why this priority**: A company needs a useful queue rather than downloading everything to find relevant work.

**Independent Test**: Create artifacts in different states and apply each filter alone and in combination.

**Acceptance Scenarios**:

1. **Given** matching and nonmatching artifacts, **When** the client combines filters, **Then** only artifacts matching all supplied filters appear, and filtering precedes pagination.
2. **Given** a step and signed-in people with different eligibility and reactions, **When** each asks for work needing their action, **Then** results reflect that person's actual outstanding action.

### User Story 3 - Follow a list (Priority: P3)

An app follows changes using one authenticated collection connection and refreshes bounded results.

**Why this priority**: An app must notice new or changed work without one connection per artifact.

**Independent Test**: Connect once, change multiple artifacts, refresh, disconnect and reconnect while changes occur.

**Acceptance Scenarios**:

1. **Given** an open collection stream, **When** work changes or moves into or out of a filter, **Then** the client is signaled without receiving artifact content.
2. **Given** a change during a list read or a disconnection, **When** the client refreshes on signal or reconnect, **Then** it can recover a current bounded list.
3. **Given** an expired or revoked token, **When** a stream detects it at a periodic or pre-emission check, **Then** it closes without sending another signal; previously sent or in-transit bytes cannot be recalled.

### Edge Cases

- Malformed or mismatched cursor; invalid filter, order or limit.
- Empty pages, equal timestamps, changing membership between requests, null titles and archived/unarchived artifacts.
- Changes to a person's roles and reactions, including a step requiring one of several eligible people.
- Changes arriving during initial read, reconnect, concurrent reads or bursts.
- Existing artifact and activity streams remain available and retain their semantics.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The new, versioned list operation MUST be documented for independent clients and coexist with the existing list without changing its behavior.
- **FR-002**: A request MUST return a bounded page of artifact summaries and an opaque continuation cursor when more candidates remain. A short page does not imply the end; only a null cursor does. The server MUST validate inputs and bind each cursor to its query.
- **FR-003**: The server MUST apply filters before limiting and use a stable documented order with artifact ID as a tie-breaker. A changing list is not a snapshot.
- **FR-004**: The summary MUST allow clients to identify, name and display the current position and state of work without loading every artifact's history.
- **FR-005**: Clients MUST filter by archive state, flow, current step, the signed-in person's outstanding action and updates since a time, individually or together.
- **FR-006**: A flow filter matches the current or latest flow; a current-step filter requires its flow.
- **FR-007**: Work needs the signed-in person's action when they can approve, send a revision, retry a failure or fill a required input necessary to react and have not already acted. Comments and draft saves alone do not count.
- **FR-008**: An update includes changes affecting a summary or its filters except changes to workspace role files. Each new list read evaluates current roles; role-file changes alone do not advance the artifact update time or signal the collection.
- **FR-009**: A signed-in client MUST be able to follow collection changes through one stream, with coalesced content-free signals. The stream revalidates periodically and before emitting, and closes when expiry or revocation is detected; already-sent or in-transit bytes cannot be recalled.
- **FR-010**: Except for workspace role-file changes (FR-008), the list and stream MUST let clients recover from a change during initial read and after disconnection without silently missing a relevant change.
- **FR-011**: The implementation MUST not load full artifact histories to construct list summaries; it MUST not expose inputs, comments or private snapshots through list signals.
- **FR-012**: The contract MUST document authentication, versioning and compatibility, fields, filters, ordering, pagination, errors, streams and reconnection.

### Key Entities *(include if feature involves data)*

- **Artifact summary**: A bounded representation of an artifact, its display identity, archive state and current position.
- **List query and cursor**: Filters, order, bounds and an opaque position to continue the same query.
- **Collection signal**: A content-free notice that results may have changed.

## Out of Scope *(mandatory)*

- Company-specific dashboard aggregates and the separate named-value proposal.
- Removing the existing list operation or automatically migrating all consumers.
- Migrating Studio Web Home to the new API.
- Signaling changes to workspace role files.

## Deployment Context *(mandatory)*

Studio runs in a company's environment; signed-in people, company apps and integrations reach its API. The reference Studio Web uses the same API.

## Critical Invariants *(mandatory)*

- **CI-001**: A collection stream does not reveal artifact content and closes when a check detects token revocation or expiry (FR-009, FR-011).
- **CI-002**: An artifact change racing with initial read or reconnect is not silently missed by the documented client procedure; role-file changes are excluded (FR-010).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Deterministic tests traverse multiple pages with tied timestamps and verify all unchanged matches appear once.
- **SC-002**: Deterministic tests exercise each filter, combinations and rejected cursors.
- **SC-003**: Deterministic tests demonstrate the collection signal, recovery across a read race and disconnection, and token termination.
- **SC-004**: Existing clients' list contract tests continue to pass unchanged.
- **SC-005**: Tests verify list construction does not read artifact histories.

## Assumptions

- A list is not a consistent export: clients may see repeated or missing artifacts when work changes between pages and can restart the query.
- The existing authentication and visibility rules continue to apply.
- Summary fields include ID, title, creator and dates, archive metadata and current or latest flow and step.
- Ordering is creation time descending with ID as tie-breaker, default 50 and maximum 100.
- The parallel API uses `/v1`; the existing unversioned route is preserved.
