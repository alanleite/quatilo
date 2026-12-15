# Feature Specification: Event Contracts

**Feature Directory**: `specs/001-event-contracts`

**Created**: 2026-12-03

**Status**: Implemented

**Note**: Paths were updated when the docs moved into `docs/product/`, `docs/architecture/` and `docs/contributing/` (902). Event, fact, work item, envelope and actor are implementation terms, so they now live in docs/architecture/communication.md, not in docs/product/concepts.md.

**Input**: User description (translated from Portuguese): "The `packages/contracts` package, as recorded in docs/architecture/decisions.md ('Event contracts: Zod with a fixed envelope') and the 'Envelope' section of docs/architecture/communication.md. Deliberately small scope: the envelope (closed type, integer version, and the metadata fields as a TypeScript and Zod contract), the first event types needed to exercise one fact and one work item (for example plan.approved and session.run, version 1), the mechanism that converts older versions to the current one (tested without inventing a production v2), the refusal of unknown types or versions, and a deterministic script that exports one JSON Schema per type and version, with a check in `bun run check` that fails when the exported files are out of date. Out of scope: database, persistence, fact log, who may emit an approval."

## Clarifications

### Session 2026-12-03

- Q: Is the order number, assigned when the event is stored, part of the contract? → A: Yes, in two forms: absent when writing, required when reading.
- Q: Does the contract refuse an event whose producing component is not the type's owner, and which component owns `session.run`? → A: Yes, it refuses; `session.run` belongs to the Orchestrator.
- Q: Does the contract refuse a `plan.approved` event whose actor is not a person? → A: Yes; which person may approve stays out of scope.
- Q: Is an exported version frozen before the first release? → A: No; until the first release a version may change in place and the check only detects drift. Freezing becomes a follow-up for the first release.
- Q: Do the terms event, fact, work item, envelope and actor enter docs/product/concepts.md in this feature? → A: Yes, in the same pull request, with the documentation check and a reviewed screenshot of the page.
- Q: Does docs/contributing/how-we-work.md list the contracts drift check in this pull request? → A: Yes, one line in what the single check command runs (decided at plan approval).
- Q: May the exported schema files be excluded from the repository's formatter? → A: No; the export writes them already in the formatter's output, so the export, the drift check and the formatting check agree byte for byte (decided at plan approval).

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script. Quatilo development specs do not require production metrics.

The people in these stories are **engineers** (docs/product/people.md) building Studio, the Orchestrator and the Runner. The contracts are shared by the three components; each event type belongs to the component that produces it (docs/architecture/communication.md, "Names and owners").

### User Story 1 - Validate an event against one shared contract (Priority: P1)

An engineer building a component writes or reads an event. Before writing, and again after reading, the event is checked against one shared contract: the fixed envelope plus the payload schema of its type and version. A valid event comes back typed; anything else comes back as a refusal that says what was wrong. The first two types are one fact, `plan.approved`, and one work item, `session.run`, both at version 1.

**Why this priority**: Every later feature that writes or reads events depends on this contract. Without it, Studio, the Orchestrator and the Runner cannot agree on what an event is.

**Independent Test**: Fast tests feed valid and invalid events of both types to the contract and assert the typed result or the exact refusal, with no infrastructure.

**Acceptance Scenarios**:

1. **Given** a `plan.approved` version 1 event with a complete envelope and a valid payload, **When** it is validated, **Then** it is accepted and returned with its envelope fields and payload typed.
2. **Given** a `session.run` version 1 event with a complete envelope and a valid payload, **When** it is validated, **Then** it is accepted and returned typed as a work item.
3. **Given** an event whose type is not one of the registered types, **When** it is validated, **Then** it is refused as an unknown type, and the refusal names the type it received.
4. **Given** an event of a registered type with a version that is not registered for that type, **When** it is validated, **Then** it is refused as an unknown version, and the refusal names the type and the version.
5. **Given** an event with a version that is not a positive integer (0, negative, fractional, or text), **When** it is validated, **Then** it is refused as an invalid envelope.
6. **Given** an event missing a required envelope field, or with an actor kind that is not person, component or agent session, **When** it is validated, **Then** it is refused as an invalid envelope that names the field.
7. **Given** an event of a known type and version whose payload breaks its schema, including a field the schema does not define, **When** it is validated, **Then** it is refused as an invalid payload that names the field.
8. **Given** an event whose producing component is not the owner of its type, such as a `session.run` produced by Studio, **When** it is validated, **Then** it is refused as an invalid envelope that names the producer.
9. **Given** a `plan.approved` event whose actor kind is component or agent session, **When** it is validated, **Then** it is refused as an invalid envelope that names the actor.
10. **Given** an event being validated for writing, **When** it carries an order number, **Then** it is refused; **and given** an event being validated for reading, **When** it lacks an order number or the number is not a positive integer, **Then** it is refused as an invalid envelope.

---

### User Story 2 - Read an older version as the current one (Priority: P2)

An engineer reading events only handles the current version of each type. When an event of an older version is read, the contracts convert it step by step to the current version, so the reader never sees an older shape.

**Why this priority**: The decision in docs/architecture/decisions.md promises that readers only know the current version. The mechanism must exist and be proven before the first real version change, but no production type has a second version yet.

**Independent Test**: Fast tests register a test-only event type with several versions and converters, outside the production set of types, and assert that events of every older version are read as the current version.

**Acceptance Scenarios**:

1. **Given** a test-only type whose current version is 3, with converters from 1 to 2 and from 2 to 3, **When** a valid version 1 event is read, **Then** the result is a version 3 event that passes the version 3 schema, with its envelope identity (id, type, time, producer, actor) unchanged.
2. **Given** the same test-only type, **When** a valid version 3 event is read, **Then** it is returned unchanged.
3. **Given** a converter whose output does not pass the next version's schema, **When** an older event is read, **Then** it is refused, never returned half-converted.
4. **Given** a registered type with an older version that has no converter to the next version, **When** the contract's completeness test runs, **Then** it fails and names the type and version.
5. **Given** a writer that tries to validate an older version for writing, **When** it is validated for writing, **Then** it is refused: only the current version of a type is written.
6. **Given** the production set of types, **When** it is listed, **Then** the test-only type is not in it.

---

### User Story 3 - Exported schemas that never drift (Priority: P3)

An engineer, or a tool outside the codebase, needs the contract of each event type and version as a standard, language-neutral schema file. One command exports one file per type and version. The repository's single check command fails when the exported files no longer match the contracts.

**Why this priority**: The exported files make the contracts reviewable in a pull request and usable outside the code, and the check keeps them honest. It depends on the contracts from User Story 1.

**Independent Test**: Run the export, change a contract without exporting, and confirm the check fails naming the file; export again and confirm the check passes.

**Acceptance Scenarios**:

1. **Given** the current contracts, **When** the export runs twice, **Then** both runs produce byte-identical files, one per registered production type and version, with stable names derived from the type and version.
2. **Given** a contract changed without running the export, **When** the check runs, **Then** it fails and names the file that is out of date.
3. **Given** an exported file that was deleted, or an extra file that matches no registered type and version, **When** the check runs, **Then** it fails and names the missing or extra file.
4. **Given** the files exported after the change, **When** the check runs, **Then** it passes.
5. **Given** the repository's single check command, **When** it runs, **Then** it includes the drift check.
6. **Given** a change to an already exported version followed by a new export, **When** the check runs, **Then** it passes: before the first release, versions are not frozen.

---

### User Story 4 - One vocabulary for events (Priority: P4)

An engineer or a contributor reading the docs finds event, fact, work item, envelope and actor defined in docs/product/concepts.md, with the same meaning the contracts and docs/architecture/communication.md use.

**Why this priority**: The constitution requires specs and docs to use the vocabulary of docs/product/concepts.md, and new terms are added there first. The contracts introduce these terms to the code, so the glossary must carry them.

**Independent Test**: Check that docs/product/concepts.md defines the five terms, run the documentation check, and review a screenshot of the page.

**Acceptance Scenarios**:

1. **Given** docs/product/concepts.md after this feature, **When** it is read, **Then** it defines event, fact, work item, envelope and actor, and each definition matches docs/architecture/communication.md.
2. **Given** the changed page, **When** the documentation check runs, **Then** it passes, and a screenshot of the page has been reviewed before completion is reported.

---

### Edge Cases

- A type name differing only in case or spacing from a registered type, such as `Plan.Approved` or `plan.approved` followed by a trailing space, is an unknown type.
- A version given as text (`"1"`) or with a fractional part (`1.5`) is an invalid envelope, not version 1. In JSON, `1.0` is the integer 1 and is version 1.
- A version greater than the current version of a known type is an unknown version, not something to convert.
- Extra fields in the envelope that the contract does not define are refused.
- Optional envelope fields (artifact, artifact version, flow run, causing event) that a type requires are refused when missing for that type.
- A time without a timezone, or not a valid instant, is an invalid envelope.
- The test-only type used to prove conversion is never exported and never accepted when validating production events.
- A converter that throws is reported as a refusal for that event, not as a crash of the caller.
- An event produced by a component that does not own its type is refused even when its envelope and payload are otherwise valid.
- A `plan.approved` event with an agent session or a component as actor is refused; the contract does not judge which person may approve.
- An order number on an event being written, or a missing order number on an event being read, is refused.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `packages/contracts` MUST define the envelope once, from a single definition that serves both as a static type for the components' code and as a runtime validator, using the schema technology recorded in docs/architecture/decisions.md.
- **FR-002**: The envelope MUST contain: id, type, version, time, the producing component, and the actor with its kind. It MUST allow, when a type uses them: the artifact, the artifact version, the flow run and the event that caused it. The envelope MUST exist in two forms: the written form, which MUST NOT carry an order number because it is assigned when the event is stored, and the read form, which MUST carry the order number as a positive integer.
- **FR-003**: The type MUST be one of a closed, registered set. Any other value MUST be refused as an unknown type.
- **FR-004**: The version MUST be a positive integer. A version not registered for its type MUST be refused as an unknown version.
- **FR-005**: The actor kind MUST be one of person, component or agent session, and the producing component MUST be one of Studio, Orchestrator or Runner.
- **FR-006**: Each registered type MUST declare whether it is a fact or a work item and which one component owns it. An event whose producing component is not the owner of its type MUST be refused as an invalid envelope.
- **FR-007**: The contracts MUST register `plan.approved` version 1, a fact owned by Studio. Its envelope MUST carry the artifact and the artifact version that were approved, and its actor kind MUST be person; any other actor kind MUST be refused as an invalid envelope.
- **FR-008**: The contracts MUST register `session.run` version 1, a work item owned by the Orchestrator. Its envelope MUST carry the flow run it belongs to.
- **FR-009**: The payload MUST be validated against the schema of the event's type and version. Fields the schema does not define MUST be refused.
- **FR-010**: Validation for reading MUST return either the event in the current version of its type, or a refusal whose category is one of unknown type, unknown version, invalid envelope or invalid payload, together with the event id, type and version when they are readable and the offending field when there is one.
- **FR-011**: Validation for writing MUST accept only the current version of a type.
- **FR-012**: Every version older than the current one MUST have a converter to the next version. Reading an older event MUST apply the converters in order up to the current version and MUST validate the result against the current schema before returning it. The envelope's id, type, time, producer and actor MUST be preserved; only version and payload change.
- **FR-013**: The conversion mechanism MUST be proven by tests that use a test-only type with at least three versions; the test-only type MUST NOT be part of the production set of types.
- **FR-014**: A deterministic test MUST fail when any registered older version lacks a converter to the next version.
- **FR-015**: An export command MUST write one schema file per registered production type and version, in the standard, language-neutral schema format named in docs/architecture/communication.md, each describing the full event (envelope and payload) of that type and version. Repeated runs MUST produce byte-identical output, already in the form the repository's formatting check accepts.
- **FR-016**: A drift check MUST regenerate the export in memory, compare it with the committed files, and fail naming every changed, missing or extra file. The repository's single check command MUST run it.
- **FR-017**: `packages/contracts` MUST contain only contracts, converters and the export: no domain logic, no storage and no calls between components.
- **FR-018**: docs/product/concepts.md MUST define event, fact, work item, envelope and actor, with the meaning used in docs/architecture/communication.md and in this spec, in the same pull request as the contracts.
- **FR-019**: Until Quatilo's first release, a registered version MAY change in place; the drift check only compares the committed files with the current contracts and MUST NOT refuse a change to an already exported version.
- **FR-020**: docs/contributing/how-we-work.md MUST list the contracts drift check among what the repository's single check command runs.

### Key Entities

- **Event**: an envelope plus a payload. Either a fact (something that happened) or a work item (something one component must do).
- **Envelope**: the fixed metadata every event carries: id, type, version, time, producing component, actor and actor kind, and optionally artifact, artifact version, flow run and causing event. Its read form also carries the order number; its written form does not.
- **Actor**: who caused the event: a person, a component or an agent session.
- **Event type**: a registered name such as `plan.approved`, its kind (fact or work), its one owning component, and its versions. Facts are named in the past tense, work in the imperative.
- **Event version**: a positive integer per type, each with its own payload schema; the highest is the current one. Not to be confused with an artifact's version (docs/product/concepts.md).
- **Converter**: turns the payload of one version of a type into the payload of the next version.
- **Refusal**: the result of a failed validation, with its category and details.
- **Exported schema file**: the language-neutral description of one type and version, committed to the repository.

## Out of Scope *(mandatory)*

- Storing events: tables, columns, indexes, inserts or queries.
- The fact log: ordering, locks, reader positions, notifications and polling.
- Work item mechanics: claims, leases, attempts, retries and late results.
- Which person may approve a plan, and the database rule that refuses approvals whose actor is not a person.
- What a component does when it meets a refusal (stopping and reporting); this feature only produces the refusal.
- Any production event type other than `plan.approved` and `session.run`, such as `session.finished` or `runner.lost`.
- A second production version of any type.
- Freezing exported versions so a check refuses changes to them; this is a follow-up for Quatilo's first release.
- Publishing the exported schema files anywhere outside the repository.
- Glossary terms beyond event, fact, work item, envelope and actor, and docs pages other than docs/product/concepts.md and the one line in docs/contributing/how-we-work.md (FR-020).

## Deployment Context *(mandatory)*

- The contracts are code inside Quatilo, shipped with Studio, the Orchestrator and the Runner, which run in the company's own infrastructure. They have no network entry point of their own.
- The events they validate are written by Quatilo's own components to the company's database; an event from an unknown type or version only appears when component versions are mixed or data is corrupted.
- The export command and the drift check run on engineers' machines, in the commit hook and in continuous integration of the Quatilo repository.
- The glossary change is part of the Quatilo docs site, read by the people building and evaluating Quatilo.

## Success Criteria *(mandatory)*

### Measurable Outcomes

Each acceptance criterion MUST be verifiable by a deterministic test or script. Quatilo's own development specs do not require production metrics, launch metrics or rollback metrics.

- **SC-001**: Every acceptance scenario in User Stories 1 and 2 is covered by a fast test that runs without infrastructure, and each test fails when the behavior it covers is removed.
- **SC-002**: For each of the four refusal categories, at least one test asserts that category and no other.
- **SC-003**: Running the export twice in a row produces no change in the repository.
- **SC-004**: Changing one payload field of `plan.approved` version 1 without exporting makes the single check command fail and name the `plan.approved` version 1 file; exporting again makes it pass.
- **SC-005**: Removing any one converter of the test-only type makes the completeness test fail.
- **SC-006**: The production set of types contains exactly `plan.approved` version 1, owned by Studio, and `session.run` version 1, owned by the Orchestrator, and the export contains exactly one file for each.
- **SC-007**: docs/product/concepts.md defines event, fact, work item, envelope and actor, and the documentation check passes with that page changed.

## Assumptions

- Payloads of the first two types are minimal: only what is needed to exercise one fact and one work item. Later features grow them by adding optional fields or new versions.
- The event id is a globally unique identifier chosen by the producer, and time is an instant with a timezone.
- Components ship together in one release (docs/architecture/communication.md), so refusing unknown fields and unknown versions does not break a correctly installed system.
- The schema technology and the export format are the ones already recorded in docs/architecture/decisions.md and docs/architecture/communication.md; no new cross-cutting technology is introduced.
- The drift check runs in both the full and the fast check, since it needs no infrastructure.
- The rule that the contract refuses a `plan.approved` whose actor is not a person complements, and does not replace, the database rule planned for the persistence feature.
