# Feature Specification: Studio HTTP contract tests

**Feature Directory**: `specs/042-studio-api-contract-tests`
**Created**: 2026-12-12
**Status**: Implemented
**Input**: Protect the existing contract between Studio and Studio Web without changing production code.

## User Scenarios & Testing

### User Story 1 - Detect contract drift (Priority: P1)

An engineer changing Studio or Studio Web receives a test failure when an
essential request or response used by the reference client no longer matches.

**Why this priority**: Independent types can compile while the actual exchange breaks.

**Independent Test**: Run the client against Studio with a disposable database,
then change an essential response field on one side and observe a failure.

**Acceptance Scenarios**:

1. **Given** the real Studio and the reference client, **When** each client route
   is exercised, **Then** the requests and representative responses are checked.
2. **Given** a response with an essential field renamed on only one side,
   **When** the affected test runs, **Then** it fails.
3. **Given** an invalid session, missing resource, conflict or invalid input,
   **When** the client makes the request, **Then** the refusal is checked.

### Edge Cases

- Streams deliver events incrementally and must be cancelled after the test.
- Optional fields and multiple states need representative examples; extra fields
  are not prohibited.
- A null restart note is distinct from an absent or null request body.

## Requirements

### Functional Requirements

- **FR-001**: The integration suite MUST exercise every HTTP route used by the
  Studio Web adapter through that adapter against the real Studio.
- **FR-002**: It MUST check essential response fields and values for flows,
  catalog, artifact lists and details, steps, writes and streams.
- **FR-003**: It MUST exercise representative success requests including retry
  and restart with a null note, and refusals including 401, 404, 409 and validation.
- **FR-004**: It MUST use synthetic data and disposable integration databases;
  no paid model or external provider is called.
- **FR-005**: It MUST prove at least one essential response field mismatch makes
  its test fail, and restore the temporary mutation.
- **FR-006**: No production source or SQL changes are included.

### Key Entities

- **Studio API exchange**: a request made by the web client and its real response.
- **Artifact and flow run**: synthetic state used to exercise exchanges.

## Out of Scope

- Changes to production behavior, new shared packages or response validation.
- Changes to unrelated API contracts or audit findings.

## Deployment Context

Tests run locally against a real Studio process and a disposable PostgreSQL
database, using synthetic accounts, workspace data and responses.

## Critical Invariants

- **CI-001**: A renamed essential response field on one side is detected (FR-002, FR-005).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Every route used by the adapter has an identified integration test.
- **SC-002**: The required refusal categories and both success requests pass.
- **SC-003**: The deliberate mutation produces a failure and is restored.
- **SC-004**: The synthetic check and integration suites pass; check budgets hold.

## Assumptions

- Existing behavior and documented contracts determine expectations; extra
  response properties remain allowed.
