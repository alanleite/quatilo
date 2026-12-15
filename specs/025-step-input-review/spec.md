# Feature Specification: Step input review

**Feature Directory**: `specs/025-step-input-review`

**Created**: 2026-12-09

**Status**: Implemented

**Input**: Alan's decisions on step inputs and approval, 9 December 2026.

## User Scenarios & Testing

### User Story 1 - Submit answers before approval (Priority: P1)

People answer the same questions independently and review the consolidated
version before approving it.

**Why this priority**: An approval must cover the answers, not a version that
does not contain them.

**Independent Test**: Submit responses from the required roles, inspect the
resulting version and approve it.

**Acceptance Scenarios**:

1. **Given** any editable field in a version, **When** a person reads its
   actions or attempts approval, **Then** only sending for review is available
   and approval is refused.
2. **Given** the required people and roles sent their answers, **When** the
   rule is met, **Then** one round writes the next version in the same step.
3. **Given** the next version has no editable fields, **When** people react,
   **Then** they may approve or request changes; the existing rule decides
   whether the step finishes or another round starts.
4. **Given** the next version still has an editable field, **When** it opens,
   **Then** people send responses again instead of approving it.

### User Story 2 - Structure form answers (Priority: P2)

A person writes an idea or describes a fix without AI anchoring their answer;
AI then structures and judges the submitted responses in one round.

**Why this priority**: Later steps need the approved content rather than a
snapshot of unprocessed answers.

**Independent Test**: Complete either form and inspect the new version and the
next step's context.

**Acceptance Scenarios**:

1. **Given** a form's answers meet the step's rule, **When** its skill runs,
   **Then** it writes one version with structured read-only content or asks
   for missing information through editable fields.
2. **Given** a completed step, **When** the next step runs, **Then** it reads
   the approved version containing the answers, with snapshots retained as
   audit records.

### User Story 3 - Follow the review (Priority: P3)

People see who has sent their answers and can discuss without restarting work.

**Why this priority**: People need to understand what the rule still awaits.

**Independent Test**: Submit one response while a second role is outstanding,
and add a comment.

**Acceptance Scenarios**:

1. **Given** a person has sent answers, **When** someone reads the step,
   **Then** the app identifies the sender and the remaining rule progress.
2. **Given** an open version, **When** someone comments, **Then** the comment
   is visible and no round starts solely because of the comment.

### Edge Cases

- An optional or already filled editable field still blocks approval.
- A required input must be filled before its person can send a reaction.
- Declared and AI-added fields obey the same gate; a declared editable field
  can become read-only without changing its identity or component.
- AI-added fields may become read-only in the next version or disappear.
- Empty, unsubmitted drafts do not become submitted answers; non-counting
  reactions do not satisfy the rule.
- Stale writes, concurrent submissions and failed rounds retain the existing
  server-side protections and recovery behavior.
- A flow offering inputs without a skill to process them is refused, and an
  AI result cannot strand a step by introducing inputs without such a skill.

## Requirements

### Functional Requirements

- **FR-001**: Studio MUST decide actions and reject approval based on whether
  the current version has any editable field, irrespective of field origin.
- **FR-002**: Sending answers MUST record a revision request and the person's
  submitted snapshot; required inputs MUST be filled before sending, and the
  existing minimum and role rule MUST govern progress.
- **FR-003**: When that rule is met, a revision MUST run in the same step and
  write one new version; no limit is imposed on the number of revisions.
- **FR-004**: A version without editable fields MUST offer approval and requests
  for changes, with the existing rule governing the outcome.
- **FR-005**: A declared editable field MUST be allowed to become read-only in
  a subsequent version while its declared identity, component and props remain.
- **FR-006**: Steps MUST have a revision skill to process answers or requests
  for changes; Studio MUST refuse a flow without one. The idea
  and fix forms MUST obtain one. The skills MUST consolidate submitted answers
  into read-only content or ask for missing information; they MUST use the
  latest submitted reaction snapshots, not unsubmitted drafts.
- **FR-007**: People MUST receive the same fields, write free-form answers, and
  retain the ability to comment without causing a round.
- **FR-008**: Later steps MUST use the approved version as the source of
  consolidated answers; approval snapshots remain available for audit.
- **FR-009**: The reference app MUST offer the appropriate actions and show who
  has sent answers while the version awaits the rule.
- **FR-010**: The standard bet-cycle skills MUST incorporate submitted answers
  and use approved version contents in later steps.

### Key Entities

- **Version** and **reaction**: as defined in [Concepts](../../docs/product/concepts.md).
- **Round**: as defined in [Studio](../../docs/architecture/studio.md).

## Out of Scope

- Confidence scores.
- Evidence verification and uploading files as proof.
- Migration or compatibility for old runs or data.
- Staging cleanup, which the lead handles separately.

## Deployment Context

- Studio and its reference app serve a company's signed-in people and agents
  through the existing workspace, API and Runner boundaries.
- Before the first release the schema may be recreated; no old-run migration
  is included.

## Critical Invariants

- **CI-001**: No version with an editable field can be approved (FR-001).
- **CI-002**: Only a person's approval of the exact current version can finish
  a step, after the existing role and count rule is satisfied (FR-002, FR-004).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Deterministic tests reject approval for every combination of
  declared or added, optional or required, empty or filled editable field.
- **SC-002**: Deterministic tests cover the complete submit, revise and approve
  path, including a repeated input version and rule progress.
- **SC-003**: Deterministic tests cover form skills, invalid configurations,
  comments, stale writes and competing submissions.
- **SC-004**: A deterministic rendering test verifies that the input state
  offers only sending for review, identifies senders and shows approved
  content when finished. Browser screenshots complement that evidence.

## Assumptions

- Existing authentication, authorization, immutable history and retry rules
  continue to apply.
