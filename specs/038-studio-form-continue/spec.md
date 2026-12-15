# Feature Specification: Studio forms and unrestricted continuation

**Feature Directory**: `specs/038-studio-form-continue`

**Created**: 2026-12-11

**Status**: Implemented

**Input**: Alan's independent choices of skill-free steps and steps without
designated approvers, with a person continuing the flow.

## Clarifications

### Session 2026-12-11

- Q: How should a flow declare no designated approvers? → A: Omit `rule`; the effective rule is one person of any role. Zero people is invalid; the API offers approve normally.
- Q: What should happen to a read-only field declared on a skill-free step? → A: Accept the flow; the workflow designer finds and corrects any unusable field.
- Q: Which values should the next step receive when multiple approvers submit different values on a skill-free step? → A: Every counted approver's submitted snapshot, identified by person, without merging.
- Q: What fact should Continue record? → A: The usual person-authored `version.approved` for the exact version, then `step.finished`.
- Q: How should a skill-driven step without designated approvers behave with inputs or a revision request? → A: Preserve spec 025: one person can submit answers or request revision; Continue approves only a version without inputs.
- Q: May a plan without designated approvers authorize execution? → A: Yes, because Continue records a person's approval of the exact version.
- Q: May a title field in a skill-free step provide the artifact title? → A: No; the source remains a read-only field written by AI.
- Q: Should this change include the reference web app? → A: Do not change its code. Navigate and capture its current behavior for skill-free and no-rule steps, including the hidden approval limit, and capture changed documentation pages.

## User Scenarios & Testing

### User Story 1 - Complete a form without AI (Priority: P1)

A person fills a step's fields and approves it without an AI round. Later work
receives the submitted values.

**Why this priority**: A company can collect human input without requiring AI.

**Independent Test**: Fill and approve a skill-free step with a following
skill-driven step, then inspect that step's request.

**Acceptance Scenarios**:

1. **Given** a step with neither start nor revision skill, **When** it starts,
   **Then** its declared fields open without requesting a round.
2. **Given** that step has an input, **When** a person has filled every
   required input, **Then** the API offers approval and not revision.
3. **Given** a required input is empty, **When** approval is attempted, **Then**
   Studio refuses it and the step remains open.
4. **Given** the step's approval rule is met, **When** it finishes, **Then** the
   next round's finished-step data contains its submitted values.
5. **Given** the step has no skill, **When** revision is requested directly,
   **Then** Studio refuses it and starts no round.

### User Story 2 - Continue without designated approvers (Priority: P1)

A signed-in person continues a step whose flow does not designate approvers.

**Why this priority**: Companies can allow any person to move a flow forward.

**Independent Test**: Continue a step without designated approvers and observe
the recorded person and the following step.

**Acceptance Scenarios**:

1. **Given** a step without a declared rule is ready to approve, **When**
   a signed-in person reads its actions, **Then** the API offers approval.
2. **Given** such a skill-free step and its required inputs are filled, **When** an
   eligible person continues, **Then** Studio records that person, finishes
   the step and starts the next step once; the recorded reaction is an approval.
3. **Given** two people continue concurrently, **When** their requests compete,
   **Then** only one finishes the current step; the other cannot finish it again.
4. **Given** a skill-free step with an approval rule, **When** it is approved,
   **Then** its declared minimum and roles still determine when it finishes.
5. **Given** a skill-driven step without a declared rule has inputs, **When**
   one person submits answers, **Then** it starts a revision rather than
   finishing; approval becomes available only on a version without inputs.
6. **Given** a skill-driven step without a declared rule has no inputs, **When**
   any signed-in person approves it, **Then** it finishes.

### User Story 3 - Preserve existing skill-driven reviews (Priority: P1)

Existing flows keep their established review and approval behavior.

**Independent Test**: Run an existing skill-driven step with editable fields
and a declared approval rule through submission, revision and approval.

**Acceptance Scenarios**:

1. **Given** a step with a skill and its existing approval rule, **When** its
   current version has an input, **Then** approval is refused and answers are
   sent for review as in spec 025.
2. **Given** the same step has a version with no inputs, **When** people react,
   **Then** the existing revision and approval behavior remains unchanged.

### Edge Cases

- Skill presence and the approval rule are independent choices; all four
  combinations must be addressed.
- Reactions and input writes name the current version; stale or competing
  writes cannot alter a finished step.
- Empty required inputs block a person's reaction, including continuation.
- The recorded input comes from submitted snapshots, not unsubmitted drafts.
- Editing inputs after an approval does not change that recorded snapshot; a
  later approval by the same person replaces their prior snapshot.
- Finished content, recorded reactions and subsequent requests must not
  silently discard or invent input values.
- The artifact title source remains a read-only field written by AI, as in
  spec 028; a skill-free step cannot fill it, so such a flow remains untitled
  until a person renames it or another eligible version supplies a title.

## Requirements

### Functional Requirements

- **FR-001**: Studio MUST accept a step with neither skill, open its declared
  fields in a version Studio records from the declarations without a round,
  and never request a round for that step.
- **FR-002**: Studio MUST offer approval for a skill-free step even if it has
  inputs, subject to required inputs and its declared approval rule.
- **FR-003**: Studio MUST NOT offer revision for a skill-free step and MUST
  refuse a direct revision request.
- **FR-004**: Studio MUST record submitted values with each person's reaction
  and make the approved form data available in the `finishedSteps` request to
  subsequent rounds as each counted approver's own latest submitted snapshot,
  without merging or using drafts.
- **FR-005**: A flow MUST be able to declare a step with no designated
  approvers by omitting `rule`, independently of its skills. Its effective
  rule MUST require one person and no roles; `minPeople: 0` MUST remain invalid.
  An empty role list counts every signed-in person, including one with no roles.
  Any signed-in person with access may approve, and that approval finishes the
  current version's step. Skill-driven input review remains unchanged.
- **FR-006**: The API MUST offer approve normally and the server MUST verify
  the current state and required inputs; no new action or UI label is added.
- **FR-007**: Studio MUST retain the configured approval rule for skill-free
  steps that declare one, including required roles and minimum people.
- **FR-008**: All skill-driven steps MUST retain spec 025's input review and
  approval behavior. FR-001, FR-006 and CI-001 of spec 025 change only for
  skill-free steps.
- **FR-009**: Existing valid workspace flows MUST retain their meaning.
- **FR-010**: Continue MUST record the ordinary `version.approved` fact with
  the person and exact version, followed by `step.finished`; a finished step
  MUST remain immutable. This approval may authorize an execution of the
  exact approved plan under the existing safeguards.
- **FR-011**: A workspace title source MUST remain a read-only field supplied
  by an AI-written version, not a skill-free form input.
- **FR-012**: Studio MUST accept read-only fields on a skill-free step; the
  workflow designer is responsible for correcting unfillable fields.

### Key Entities

- **Flow step**: A configured set of fields, skills and human decision rule.
- **Reaction snapshot**: A person's submitted input values tied to a version.
- **Finished step data**: The version and submitted information made available
  to subsequent steps.

## Out of Scope

- Changes to Prod, staging, a pilot company's installation or real workspaces.
- Real model calls or provider-token-based tests.
- Editing finished steps.
- Studio web app code changes.

## Deployment Context

- Studio and its reference app serve signed-in people in a company environment.
  Studio alone verifies step transitions and supplies data to Runner requests.
- The full check uses synthetic responses and disposable test infrastructure.

## Critical Invariants

- **CI-001**: A skill-driven step cannot approve a
  version with an input (FR-008).
- **CI-002**: Only a person acting on the current version can finish a step,
  and configured minimum and role rules cannot be bypassed (FR-002, FR-005,
  FR-007, FR-010).
- **CI-003**: A finished form's submitted values are not replaced with drafts
  or lost before subsequent rounds receive them (FR-004).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Deterministic tests cover all combinations of skills and
  designated approvers, including invalid, stale and competing actions.
- **SC-002**: Deterministic tests prove required input validation, rejected
  revision and the submitted values received by the following round.
- **SC-003**: Existing skill-driven review behavior and valid workspaces pass
  regression tests.
- **SC-004**: The PR reports whether the unchanged Studio web app offers
  approval for a skill-free step with inputs, based on an inspected code path
  and reviewed screenshots of the unchanged app.

## Assumptions

- A signed-in person's existing access, version checks, immutable history and
  configured reactions remain in force.
