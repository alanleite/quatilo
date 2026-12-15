# Feature Specification: Clear feedback after a reaction

**Feature Directory**: `specs/011-reaction-feedback`

**Created**: 2026-12-08

**Status**: Implemented

**Input**: User description (translated from Portuguese and condensed): "Testing on staging, on a step whose rule needs 2 people, the maintainer clicked 'Request revision'. The rule was not met yet (one person counts once, even holding both roles), so by design no round started. The app showed only '1 of 2 · at least 2 people', the buttons stayed the same, he clicked again and a second identical `version.revision-requested` fact was recorded; he thought it was broken. (1) Web app: after a person reacts, the step says plainly what happened and what is missing: their current reaction on this version, that it is recorded and waiting, who or what is still missing (how many more people, the roles still missing by name, and when the rule is met with a revision request, that AI is writing the next version), and who has reacted so far with their reaction. The button of the reaction they already gave cannot repeat it; the other one reads as changing their reaction. (2) Studio: a reaction identical to the same person's latest reaction on the same version is a no-op: it succeeds, records no new fact and changes nothing; changing to the other reaction still works and the last one counts. Keep it small."

## Clarifications

No questions: the input settles the behavior, and `docs/architecture/studio.md` ("Reaction", "Rule", "A step, start to finish") and `specs/007-studio/contracts/api.md` settle the rest. The choices this spec makes where the input is silent are under Assumptions.

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script.

The people are the **contributors** and **approvers** of docs/product/people.md, reacting to a step through the Studio web app or any client of the API. The no-op belongs to **Studio**; the wording and the buttons belong to the **Studio web app**.

### User Story 1 - Repeating a reaction changes nothing (Priority: P1)

A person who already requested a revision on a version sends the same request again, with the same inputs. Studio answers as for any reaction, with the step's state, and records nothing: no reaction, no fact, no round. When they change to approve, or change an input and react again, Studio records the reaction as before and their last one counts.

**Why this priority**: A repeated identical reaction adds a fact that says nothing new, and a client that retries or a person who clicks twice must not fill the log.

**Independent Test**: Through Studio's API on its fakes, and through the web app's API contract on the fake and on Studio over the development database, react twice identically and check the second answer, the reactions read back and the facts recorded; then change the reaction and check it is recorded.

**Acceptance Scenarios**:

1. **Given** a person whose latest reaction on the open version is a revision request, **When** they request a revision again with the same inputs and the same roles, **Then** Studio answers 201 with the step's state, and records no reaction and no fact.
2. **Given** the same person, **When** they approve, **Then** Studio records the approval and its fact, and their approval is the reaction that counts.
3. **Given** a person who approved, **When** they change one of their inputs and approve again, **Then** Studio records the new approval with the new snapshot.
4. **Given** a person who approved, **When** their roles change in the workspace's `teams/` folder and they approve again, **Then** Studio records the new approval with the roles they hold now.

---

### User Story 2 - The step says what a reaction did and what is missing (Priority: P1)

After reacting, a person reads on the step: what they did on this version ("You requested a revision on version 1."), that it is recorded, what the rule still waits for (how many more people, the roles still missing by name), or, when the rule is met with a revision request, that AI is writing the next version; and who reacted so far with their reaction. The button of the reaction they gave is disabled and labelled as done; the other one reads as changing their reaction. When they changed an input since reacting, the same button is enabled again and says it reacts with their changes.

**Why this priority**: Without it the page looks unchanged after a reaction that by design starts nothing, and the person clicks again thinking it failed.

**Independent Test**: Decide the step page from fixture step answers with the pure domain, render the screen from them without a browser, and capture each state in the disposable browsers.

**Acceptance Scenarios**:

1. **Given** a step whose rule needs 2 people with the roles product and engineering, and a person holding both who requested a revision, **When** they read the step, **Then** it says they requested a revision on this version, that it is recorded and waits for 1 more person, lists them with "Requested a revision", disables "Request revision" labelled "Revision requested", and offers "Approve instead".
2. **Given** the same step after one product person approved, **When** they read it, **Then** it says what is missing: 1 more person and the role engineering, by name.
3. **Given** the rule was met with a revision request, **When** the step is writing, **Then** it says the rule is met and AI is writing the next version, with who reacted.
4. **Given** a person who approved and then typed a different value in an input, **When** they read the step, **Then** the approve button is enabled and says it approves with their changes.
5. **Given** a person whose reaction does not count, **When** they read the step, **Then** it says their reaction does not count toward the rule because they hold none of its roles.
6. **Given** a person who has not reacted, **When** they read an open step, **Then** it says what the rule waits for, and both buttons read as before.

### Edge Cases

- A repeated reaction after the person cleared a required input is refused with `required-input`, as any reaction.
- A repeated reaction on a step without a revision skill is refused with `no-revision-skill`, as any revision request there.
- A repeated reaction on a stale version, while a round writes, after it failed or on a finished step is refused as any write.
- The roles compared are the same set, whatever their order.
- The step read does not say which roles a person holds now, so the web app cannot tell that their roles changed since their reaction: its button stays done, and only another client records the reaction again with the new roles.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Studio MUST treat a reaction whose kind, roles (as a set) and snapshot equal those of the same person's latest reaction on the same version as a no-op: it answers 201 with the step's current state and records no reaction, fact, round or work item.
- **FR-002**: Every other reaction MUST be recorded as before, and each person's last recorded reaction counts.
- **FR-003**: The no-op MUST come after the checks every reaction passes, so a repeated reaction that would be refused is refused.
- **FR-004**: The web app MUST show, on an open or writing step where the person reacted to the shown version, their current reaction on it and whether it counts toward the rule.
- **FR-005**: The web app MUST say what the rule still waits for: the number of people still missing and each required role no counted person holds, by name; and, on a writing step whose version the person can see, that the rule is met and AI is writing the next version.
- **FR-006**: The web app MUST keep listing who reacted to the shown version with their reaction.
- **FR-007**: The button of the person's current reaction MUST be disabled and labelled as done, unless their inputs now differ from the snapshot of that reaction, when it is enabled and says it reacts with their changes; the other button MUST read as changing their reaction.
- **FR-008**: The web app's fake Studio API MUST behave as Studio on a repeated reaction, and the API contract suite MUST check it on the fake and on Studio over the development database.

### Key Entities

- **Reaction** (unchanged): person, kind, roles, counts, snapshot, time; the step read lists each person's last one on the current version, with the snapshot only on the caller's own.

## Out of Scope *(mandatory)*

- Any new field in the step read: it already holds the caller's own reaction with its snapshot, every person's last reaction and the rule's progress.
- Refusing a repeated reaction with an error, or telling the client it was a no-op in the answer.
- Changing the rule, the counting or the round.
- Deduplicating reactions already recorded.

## Deployment Context *(mandatory)*

Studio and the Studio web app run on a company's machine behind `quatilo up` or as staging on the maintainer's LAN; people sign in with local accounts. No new endpoint, port or setting.

## Critical Invariants *(mandatory)*

- Every recorded reaction has a fact with a person as actor, in the same transaction; a no-op records neither.
- The last recorded reaction of each person counts, as before.
- No API answer holds a content hash.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Reacting twice identically leaves one reaction and one fact, checked on Studio's fakes and through the API contract on the development database.
- **SC-002**: Each step-page state of User Story 2 has a fast test and a screenshot from the disposable browsers.
- **SC-003**: `bun run check` passes.

## Assumptions

- "Identical" means the same kind, the same roles and the same snapshot: a person who changed an input or whose roles changed since their reaction is recorded again, so their snapshot and roles stay current.
- The answer to a no-op is the same as to a recorded reaction, 201 with the step's state, so a client that retries needs no special case.
