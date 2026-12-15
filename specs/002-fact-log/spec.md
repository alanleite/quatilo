# Feature Specification: Fact Log

**Feature Directory**: `specs/002-fact-log`

**Created**: 2026-12-03

**Status**: Implemented

**Input**: User description (translated from Portuguese): "Feature 002: the fact log in PostgreSQL, as recorded in docs/architecture/decisions.md (PostgreSQL; communication only through events; contracts with a fixed envelope; database schema recreated until the first release; queries with SQL and postgres.js; fast and integration tests) and docs/architecture/communication.md (sections Facts, Envelope and Waking up): the schema of the facts table with the envelope in fixed columns and the payload in jsonb; writing facts in order with the lock taken just before writing, so they become visible in the order of their numbers and no reader skips one; each component keeping how far it has read, in the same transaction as what it did with the fact; facts never deleted; NOTIFY to wake and periodic polling to be sure; the command that recreates the database from scratch; integration tests against the development PostgreSQL of the repository's docker-compose.yml, including concurrent writers and readers. Out of scope: the work queue and claims (spec 003), artifacts (004), who may emit an approval."

## Clarifications

### Session 2026-12-03

- Q: docs/architecture/decisions.md allows small shared packages for contracts only; where does the shared fact log code live? → A: In a new shared package only for the fact log, with the amendment to the Repository item of docs/architecture/decisions.md in the same pull request.
- Q: Does the database rule that refuses a `plan.approved` fact whose actor is not a person belong to this feature? → A: Yes, only the actor kind; which person may approve stays out of scope.
- Q: May two instances of the same reader run at the same time? → A: Yes; the reader position stays locked while a fact is handled, so no fact is handled by both.
- Q: When handling a fact fails with an error that is not a contract refusal, does the reader stop or retry? → A: It stops and reports, with no automatic retry; a lost connection is different: the reader reconnects and continues from its stored position.
- Q: May order numbers have gaps, for example after a rolled-back write? → A: Yes; the guarantee is the order in which facts become visible.
- Q: Does a reader that has never read start from the first fact or from the latest one? → A: From the first fact.
- Q: Do the integration tests use the development database itself or a separate test database? → A: The development database of the repository's `docker-compose.yml`, recreated before the tests; no guard against pointing at another database, since the whole environment is for development and dropping the database is acceptable.
- Q: Does this feature add new terms to docs/product/concepts.md? → A: No.
- Q: Does docs/contributing/how-we-work.md document the recreate command? → A: Yes, in its Development database paragraph, in the same pull request, together with the fact that the full check now needs the development database while the fast check does not (decided at plan approval).
- Q: When one call that writes several facts is refused, what is stored? → A: None of that call's facts: the whole call is validated before anything is stored. What the rest of the caller's transaction did is the caller's responsibility (decided at the check-up).
- Q: How do worktrees share the development database, and who owns the SQL? → A: One development database for every worktree, with the compose project name fixed by the harness and no automatic stop; integration tests run one at a time. Each package owns its SQL, and the recreate command applies the SQL of every package in a fixed order; the fact log is the first package with SQL (decided at the check-up).
- Q: Is the artifact's version still called version? → A: Yes; the term stays, so the envelope keeps the artifact version field (decided at the check-up).
- Q: How is the fact log's code organized and tested? → A: By the code rules: hexagonal with an isolated domain, where pure decisions sit in the center and the database and the clock sit at the edges behind ports; each port, a record of functions passed as a parameter, has a real adapter and an in-memory fake that pass the same contract suite; no classes, errors included; a decision returns what to do and the application does it; the logic is tested without infrastructure, and integration tests are only for the adapter: our SQL, the write lock, the triggers and the row lock, including the critical invariants' proofs by mutation (decided by Alan on 2026-12-03).
- Q: Is a refused write or a stopped reader thrown or returned? → A: Returned: an expected failure is a plain value made by a function and recognized by a type guard, and throwing is only for defects (`docs/architecture/code.md`, decided by Alan on 2026-12-03). A refused call returns its refusal and the caller decides on its transaction, as US1-6 says; a stopped reader's run ends with a report of where and why it stopped.

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script. Quatilo development specs do not require production metrics.

The people in these stories are **engineers** (docs/product/people.md) building Studio, the Orchestrator and the Runner. Each component writes the facts of the types it owns and reads the facts it cares about (docs/architecture/communication.md, "Facts" and "Names and owners"). The fact log is how they do both; it is not a component of its own and never calls a component.

This feature depends on the event contracts of spec 001 (`specs/001-event-contracts`, `packages/contracts`): the envelope, its written form without an order number and its read form with one, the registered types, and the four refusal categories. Planning and implementation start only after spec 001 reaches `main`.

### User Story 1 - Write facts that every reader sees in the same order (Priority: P1)

An engineer building a component records that something happened by writing a fact inside the transaction where the component does its work. The fact is checked against the shared contract before it is stored, receives the next order number when it is stored, and becomes visible to readers only when the transaction commits. However many components write at the same time, facts become visible in the order of their numbers, so a reader that has seen fact N never later finds a newly visible fact with a number below N.

**Why this priority**: Every later feature that communicates between components needs facts that are stored once, never change and appear in one order for everyone. Without that guarantee, a reader can silently skip a fact and a component can act on an incomplete history.

**Independent Test**: Fast tests decide and write calls against the in-memory store, asserting refusals and what each refused call leaves; the contract suite and integration tests against the development PostgreSQL assert numbering, visibility in order with concurrent writers, duplicates and immutability.

**Acceptance Scenarios**:

1. **Given** an empty fact log, **When** a component writes a valid `plan.approved` version 1 fact and commits, **Then** the stored fact has every envelope field in its own column, the payload as jsonb, and an order number assigned by the database.
2. **Given** a transaction that writes a fact, **When** the transaction rolls back, **Then** no reader ever sees that fact.
3. **Given** writer A has written a fact in an open transaction, **When** writer B tries to write a fact in another transaction, **Then** B waits until A commits or rolls back, and B's fact receives a higher number than A's.
4. **Given** several writers writing facts concurrently while readers read concurrently, **When** all writers have committed, **Then** every reader has seen every committed fact exactly once, in strictly increasing order, and never saw a fact become visible with a number lower than one it had already seen.
5. **Given** a fact refused by the contract (unknown type, unknown version, invalid envelope or invalid payload), or a fact of a work type, **When** a component tries to write it, **Then** the write is refused with the contract's refusal and nothing is stored.
6. **Given** one call that writes several facts, one of them refused, **When** the call is made, **Then** it is refused before anything is stored and none of that call's facts is stored; facts written by earlier calls in the same transaction are kept or rolled back as the caller decides, except after a refusal the database finds (a duplicate id), which aborts the caller's transaction and so rolls them back.
7. **Given** a fact already stored, **When** anyone tries to change or delete it through the database, **Then** the database refuses.
8. **Given** a fact whose id is already stored, **When** a component writes it again, such as after losing the response to an earlier commit, **Then** the write is refused as a duplicate and the stored fact is unchanged, so the writer learns that the first write succeeded.
9. **Given** a fact written directly into the database, bypassing the contract, whose type is `plan.approved` and whose actor kind is not person, **When** it is inserted, **Then** the database refuses it.

---

### User Story 2 - Read every fact once and keep the place (Priority: P2)

An engineer building a component reads facts with a named reader. The reader receives the facts after its stored position, in order, validated again by the shared contract and converted to the current version of their type. The component handles each fact and stores the new position in the same transaction as what it did with the fact. If the component stops at any moment, it continues after a restart from the last position it committed, without skipping or repeating a fact whose effects were committed.

**Why this priority**: Writing facts has no value until components can act on them reliably. It depends on User Story 1.

**Independent Test**: Fast tests run readers against the in-memory store over a known sequence of facts, interrupt them at chosen points, restart them, and assert which facts were handled and what position was stored; the contract suite proves against PostgreSQL that positions are locked and move only with their transaction.

**Acceptance Scenarios**:

1. **Given** a reader that has never read, **When** it reads, **Then** it receives every stored fact from the first one, in order.
2. **Given** a reader handling a fact, **When** its handling and its new position commit in the same transaction, **Then** after a restart it receives only the facts after that position.
3. **Given** a reader whose handling of a fact fails before commit, **When** the transaction rolls back, **Then** neither the effects of the handling nor the new position are stored, and the reader stops at that fact, reports the failure and does not retry it.
4. **Given** a stored fact whose type or version the reading component does not know, **When** the reader reaches it, **Then** it stops before handling it, does not move its position past it, and reports the fact's order number, id, type and version with the contract's refusal.
5. **Given** a stored fact of an older version of a known type, **When** the reader reaches it, **Then** the handler receives it converted to the current version.
6. **Given** two readers with different names, **When** they read the same facts, **Then** each keeps its own position and neither affects the other.
7. **Given** two instances of the same reader running at the same time, **When** they read, **Then** no fact is handled by both: while one instance handles a fact, the other waits and then continues after the committed position.
8. **Given** a reader whose connection is lost while it handles a fact, **When** it reconnects, **Then** it continues from its stored position, so a fact whose handling did not commit is handled again and a committed one is not.

---

### User Story 3 - Wake at once, and never wait forever (Priority: P3)

An engineer building a component wants it to react to a new fact as soon as it is committed, without polling the database constantly, and wants it to see every new fact even when a wake-up notification is lost.

**Why this priority**: Without wake-ups, components react slowly or poll hard; without polling, a lost notification leaves a component idle while facts wait. It depends on User Stories 1 and 2.

**Independent Test**: Fast tests with a fake clock assert that a notification ends a reader's wait and that a fact with no notification is found on the next poll; the contract suite measures against PostgreSQL that a real notification reaches a listener within one second of the commit.

**Acceptance Scenarios**:

1. **Given** a reader waiting with a polling interval of one minute, **When** another connection commits a fact, **Then** the reader receives the fact within one second, woken by the notification.
2. **Given** a reader that receives no notifications, **When** a fact is committed, **Then** the reader receives it within its polling interval plus one second.
3. **Given** a transaction that writes a fact and rolls back, **When** readers are waiting, **Then** no notification is sent for it.
4. **Given** a notification, **When** a reader wakes, **Then** it reads from its stored position and relies on nothing carried in the notification.

---

### User Story 4 - Recreate the database from scratch (Priority: P4)

An engineer, or a test suite, recreates the Quatilo database from the plain SQL schema with one command, so a schema change before the first release needs no migration.

**Why this priority**: docs/architecture/decisions.md records that the schema is recreated until the first release. Every other story needs a database in a known state.

**Independent Test**: Run the command against a database with data and an outdated schema, and check that the schema matches the SQL definition and that no data remains.

**Acceptance Scenarios**:

1. **Given** a database with facts and reader positions, **When** the recreate command runs, **Then** the database holds the current schema and no facts or positions.
2. **Given** a database with no Quatilo objects, **When** the recreate command runs, **Then** it creates the schema.
3. **Given** the command runs twice in a row, **When** the second run ends, **Then** the result is the same as after the first.
4. **Given** no database address in the environment, or an unreachable database, **When** the command runs, **Then** it fails with a message naming the problem and a non-zero exit code.

---

### Edge Cases

- A rolled-back write consumes nothing a reader waits for: readers never stall on a missing number, even when order numbers have gaps.
- A transaction that writes a fact and then keeps working holds the write lock until it commits, delaying every other writer; components write facts as the last step before commit.
- A reader that meets an unknown type or version stops at that fact even when it does not care about that type, because it cannot know it does not care.
- A connection lost while a reader is handling a fact leaves the outcome to the database: after reconnecting, the reader reads its stored position and continues from there, never assuming the handling succeeded or failed.
- A connection lost while a writer commits leaves the outcome unknown to the writer; writing the same fact again with the same id tells it whether the first write was stored (duplicate) or not (stored now).
- A fact with a time in the future or the past relative to the database clock is stored as given: the instant is kept, and the read form gives it in UTC with microseconds. Order comes from the order number, never from time.
- A notification arriving while a reader is already reading does not make it handle a fact twice.
- Updating, deleting or truncating the facts table outside the recreate command is refused by the database.
- The integration tests fail, never skip, when the development PostgreSQL is not reachable.

## Requirements *(mandatory)*

### Functional Requirements

#### Schema

- **FR-001**: The database MUST store facts in one table whose columns are the envelope of spec 001: order, id, type, version, time, producing component, actor kind and actor id, and, when they apply, artifact, artifact version, flow run and causing event. The payload MUST be stored as jsonb. No envelope field MAY live inside the payload.
- **FR-002**: The order number MUST be assigned by the database when the fact is stored, MUST be unique, and MUST be a positive integer. Gaps between numbers are allowed.
- **FR-003**: The fact id MUST be unique across the table; a second fact with the same id MUST be refused.
- **FR-004**: The database MUST refuse any update or delete of a stored fact, and any truncation of the facts table, except by the recreate command (FR-019).
- **FR-005**: The database MUST support listing, in order, the facts of one artifact, of one actor, or of one flow run through an index on each of those columns.
- **FR-006**: The database MUST refuse to store a `plan.approved` fact whose actor kind is not person, independently of the contract validation (docs/architecture/communication.md, "Approvals come from people"). Only the actor kind is checked; which person may approve is out of scope.
- **FR-007**: The fact log MUST own its part of the schema as a plain SQL file kept in its package, as recorded in docs/architecture/decisions.md, including the reader positions of FR-013.

#### Writing

- **FR-008**: The fact log MUST let a component write one or more facts inside a database transaction the component already holds, so the facts and the component's other changes commit or roll back together. A refused call MUST store none of its facts; what the rest of the transaction did is the caller's responsibility. A refusal the database finds (a duplicate id) aborts the caller's transaction.
- **FR-009**: Before anything of a call is stored, every fact of the call MUST pass the written-form validation of spec 001, and its type MUST be a fact type. If one is refused, none of the call's facts is stored, and the write MUST report the contract's refusal.
- **FR-010**: Every transaction that writes facts MUST take the same database lock immediately before storing them and hold it until it ends, so facts become visible in the order of their numbers and no reader ever sees a fact with a lower number become visible after one with a higher number.
- **FR-011**: Writing a fact MUST send a database notification that is delivered only if the transaction commits. The notification only wakes readers; it MUST NOT be required for correctness.

#### Reading

- **FR-012**: A reader MUST be identified by a name. A component MAY have several readers.
- **FR-013**: The database MUST keep, for each reader name, the order number of the last fact the reader handled. A reader that has never read starts before the first fact.
- **FR-014**: A reader MUST receive the facts after its position in increasing order of their numbers, and MUST let the component handle them and store the new position in the same transaction as the handling.
- **FR-015**: Every fact read MUST pass the read-form validation of spec 001 and be converted to the current version of its type before the component handles it. On a refusal, the reader MUST stop before that fact, MUST NOT move its position past it, and MUST report the fact's order number, id, type and version together with the refusal.
- **FR-016**: When handling a fact fails, the transaction MUST roll back, the position MUST stay where it was, and the reader MUST stop and report the failure with the fact's order number; it MUST NOT retry the fact on its own. A lost connection is not a handling failure: the reader MUST reconnect and continue from its stored position.
- **FR-017**: A reader MUST wake on the notification of FR-011 and MUST also check for new facts on a polling interval, which is configuration with a default of one second. On waking, it MUST read from its stored position.
- **FR-018**: Two instances of the same reader running at the same time MUST NOT both handle the same fact: while one instance handles facts, the other waits for it to commit and then continues after the committed position. The reader position stays locked while a fact is handled.

#### Recreating and testing

- **FR-019**: One repository command MUST drop every Quatilo object in the database named by the environment and create the schema again by applying the SQL file of every package that has one, in one fixed order kept in the repository. It MUST fail with a clear message and a non-zero exit code when no database is named, the database is unreachable, or a package's SQL file is missing from the order. The fact log is the first package with SQL.
- **FR-020**: Integration tests MUST run against the development PostgreSQL of the repository's `docker-compose.yml`, shared by every worktree, recreate the schema before they run, and fail when the database is unreachable. They MUST cover concurrent writers and concurrent readers. They never stop the database.
- **FR-021**: The fast tests MUST run without a database. The logic of writing and reading MUST be tested there, against an in-memory store that passes the same contract suite as the PostgreSQL one; integration tests are only for what the adapter does against PostgreSQL.

#### Ownership

- **FR-022**: Each component writes only facts of the types it owns, as enforced by the contract of spec 001, and reads through its own named readers. The fact log is shared by Studio, the Orchestrator and the Runner and belongs to none of them; it never calls a component. The fact log lives in a new shared package of its own, used by the three components.
- **FR-023**: docs/architecture/decisions.md MUST record, in its Repository item and in the same pull request, that besides contracts the repository has a small shared package for the fact log, and still no shared domain code.
- **FR-024**: The Development database paragraph of docs/contributing/how-we-work.md MUST name the recreate command and say that it drops the Quatilo schema of the database `DATABASE_URL` names, and that the full check runs the integration tests and needs that database while the fast check does not, in the same pull request.

### Key Entities

- **Fact**: an event of a fact type (spec 001), stored once with its envelope in columns and its payload as jsonb. Never changed or deleted.
- **Order number**: the number the database assigns to a fact when it is stored; facts become visible in increasing order of it.
- **Write lock**: the one database lock every fact-writing transaction takes just before storing facts.
- **Reader**: a named consumer of facts inside a component.
- **Reader position**: for one reader name, the order number of the last fact handled, stored in the same transaction as the handling.
- **Wake-up notification**: a database notification sent on commit of a transaction that wrote facts; it carries nothing a reader relies on.
- **Schema definition**: the plain SQL files, one per package that has one, that the recreate command applies in a fixed order to an empty Quatilo schema.

## Out of Scope *(mandatory)*

- Work items and the work queue: claims, leases, attempts, retries, late results and runner liveness (spec 003).
- Artifacts, artifact versions and their storage (spec 004).
- Which person may approve anything, and authorization in general.
- Migrations and the migration runner; they start with the first release (docs/architecture/decisions.md).
- Wiring the fact log into the running Studio, Orchestrator or Runner processes, and any production fact type beyond those registered by spec 001.
- Archiving, compacting or moving old facts; facts are kept.
- Delivering facts to anything outside Quatilo's components, and any HTTP or network entry point.
- Changing the event contracts of spec 001.
- A guard that stops the recreate command or the integration tests from running against a database other than the development one; the whole environment is for development.
- New terms in docs/product/concepts.md (clarification 8).
- Restricting approval facts to Studio's database user (docs/architecture/decisions.md, "Approvals: recorded only by Studio"): it needs a database user per component and belongs to the feature that records approvals; this feature only refuses an approval whose actor is not a person (FR-006).
- Automatic retry of a fact whose handling failed.
- Performance targets beyond the concurrency covered by the success criteria.

## Deployment Context *(mandatory)*

- The fact log runs inside Studio, the Orchestrator and the Runner, which run in the company's own infrastructure and connect to the company's PostgreSQL. It has no network entry point of its own; only Quatilo's components connect to the database.
- Before Quatilo's first release, the database holds disposable data: the recreate command and the integration tests drop it freely. Nothing in this feature runs against a database with data that must survive.
- The recreate command and the integration tests run on engineers' machines against the PostgreSQL of the repository's `docker-compose.yml`, bound to the loopback interface and shared by every worktree on the machine, one integration run at a time, and in continuous integration against the PostgreSQL service of the check job.
- Facts are written only by Quatilo's own components; a fact of an unknown type or version only appears when component versions are mixed or data is corrupted.

## Critical Invariants *(mandatory)*

Each of these needs proof that its test fails without the behavior: break the behavior, run the test, see it fail, restore it.

- **CI-001**: Facts become visible in the order of their numbers: every transaction that writes facts takes the one write lock before its facts get numbers, so a reader never sees fact n+1 while fact n can still appear (FR-010, SC-003).
- **CI-002**: A stored fact is never changed or deleted, and the facts table is never truncated, outside the recreate command (FR-004, SC-005).
- **CI-003**: The database refuses a `plan.approved` fact whose actor kind is not person, even when the contract is bypassed (FR-006).
- **CI-004**: A reader's position moves past a fact only in the transaction that handled it, and never past a fact that was refused or whose handling failed (FR-014 to FR-016, SC-004).
- **CI-005**: Two instances of the same reader never both handle the same fact (FR-018, SC-002).

## Success Criteria *(mandatory)*

### Measurable Outcomes

Each acceptance criterion MUST be verifiable by a deterministic test or script. Quatilo's own development specs do not require production metrics, launch metrics or rollback metrics.

- **SC-001**: Every acceptance scenario in User Stories 1 to 4 is covered by a test that fails when the behavior it covers is removed: a fast test with the in-memory fakes for the logic, and a test against PostgreSQL, directly or through the contract suite, for what depends on our SQL, the write lock, the triggers or the row lock.
- **SC-002**: With 8 concurrent writers committing 200 facts each, some in transactions that roll back, and 4 concurrent readers, two of them instances of the same reader name, every reader name handles each of the committed facts exactly once and in strictly increasing order, and no rolled-back fact is ever seen.
- **SC-003**: Removing the write lock of FR-010 makes a deterministic integration test fail by showing a fact becoming visible after a fact with a higher number; with the lock, the same test passes. The test controls the commit order, so its result does not depend on timing luck.
- **SC-004**: A reader interrupted at each of these points, before handling, during handling and after commit, resumes after restart, or after its connection is lost and restored, with no committed fact handled twice and no fact skipped; a handling failure that is not a contract refusal stops the reader at that fact without a retry. The reader's recovery is proven with the in-memory fakes; that a lost connection fails the transaction, stores nothing and is recognized as lost is proven on PostgreSQL through the contract suite.
- **SC-005**: Every attempt to update, delete or truncate stored facts outside the recreate command is refused by the database.
- **SC-006**: A waiting reader receives a new fact within one second through the notification while its polling interval is one minute, and within its polling interval plus one second when notifications are unavailable. The reader's waiting is proven with the fakes and a fake clock; that a real notification reaches a listener within one second of the commit is proven on PostgreSQL through the contract suite.
- **SC-007**: Running the recreate command twice against a database with data leaves the schema identical to the SQL files applied in their order and no rows; the command exits non-zero when the database is unreachable; and a check fails when a package has an SQL file that the order does not list, or the order lists a file that does not exist.
- **SC-008**: The repository's single check command runs the integration tests and fails when PostgreSQL is not reachable; the fast check runs without a database.
- **SC-009**: The Repository item of docs/architecture/decisions.md names the shared fact log package, the Development database paragraph of docs/contributing/how-we-work.md names the recreate command, the documentation check passes, and screenshots of both changed pages are reviewed before completion is reported.

## Assumptions

- Spec 001 reaches `main` before this feature is planned, with the envelope fields, the written and read forms, the registered fact type `plan.approved` and the refusal categories described in `specs/001-event-contracts`. If spec 001 changes before it merges, this spec follows it.
- The pilot runs one PostgreSQL database per installation; the facts table, the reader positions and the later tables of specs 003 and 004 live in the one Quatilo schema, each package with its own SQL file.
- Components write facts as the last step of their transactions, so the write lock is held briefly; this feature does not limit how long a transaction holds it.
- Contention on the one write lock is acceptable for the pilot's volume of facts.
- The polling default of one second is configuration (docs/architecture/communication.md, "Timings are configuration").
- Integration tests use the development database of the repository's `docker-compose.yml` and recreate its schema before they run; wiping it is acceptable because the environment is for development and data is disposable before the first release.
- The harness fixes the compose project name, so every worktree uses the same development database, and keeps integration runs one at a time; this feature adds no lock of its own between runs.
- Order numbers may have gaps, for example after a rolled-back write; the guarantee is the order in which facts become visible.
- The spec uses the wording of docs/architecture/communication.md; reader and reader position stay terms of the code, not of the glossary.
