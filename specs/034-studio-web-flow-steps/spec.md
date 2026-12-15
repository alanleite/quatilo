# Feature Specification: Studio Web flow steps

**Feature Directory**: `specs/034-studio-web-flow-steps`

**Created**: 2026-12-09

**Status**: Implemented

**Input**: Make Studio Web reflect the revised Quatilo Prod change flow.

## User Scenarios & Testing

### User Story 1 - Write and review a change (Priority: P1)

A person sees the current and finished steps without empty future-step cards, and can write and send the request or answers without seeing an inapplicable approval summary.

**Why this priority**: The first screen should make the next action clear.

**Independent Test**: Render an editable version and a reviewable version of a flow with current, finished and waiting steps.

**Acceptance Scenarios**:

1. **Given** a current step and future waiting steps, **When** the person opens the step, **Then** future steps appear in the step navigation but not as empty content cards.
2. **Given** editable fields, **When** the person writes and sends them, **Then** the interface shows the action and its validation without an approval summary.
3. **Given** a version without editable fields to review, **When** the person opens it, **Then** approval progress and available review actions remain visible.
4. **Given** a request or an answer, **When** it is editable, **Then** its label fits both and makes no unsupported privacy claim.
5. **Given** long text, **When** the person edits it on desktop or mobile, **Then** the field wraps without a horizontal scrollbar.

### User Story 2 - Follow workspace navigation (Priority: P2)

The navigation labels and path reflect the workspace rather than a fixed example.

**Why this priority**: Companies configure their own flow and language.

**Independent Test**: Render the workspace navigation and an unrelated generic flow.

**Acceptance Scenarios**:

1. **Given** workspace labels, **When** a person opens work and execution, **Then** navigation uses those labels.
2. **Given** no matching workspace navigation, **When** a person opens a generic flow, **Then** it remains usable.

### Edge Cases

- Finished steps and their approval history remain accessible.
- An empty or invalid required input explains why sending is unavailable.
- A reaction already sent, a writing step and a failed round remain understandable.

## Requirements

### Functional Requirements

- **FR-001**: Studio Web MUST omit waiting steps from content cards while retaining them in step navigation.
- **FR-002**: For a version with editable fields, Studio Web MUST show the send action and its validation without the approval summary.
- **FR-003**: Studio Web MUST retain approval progress and actions on reviewable and finished versions.
- **FR-004**: Editable field wording MUST apply to both requests and answers without an unsupported privacy claim.
- **FR-005**: Editable text MUST wrap without an internal horizontal scrollbar.
- **FR-006**: Workspace-configured navigation labels MUST replace conflicting fixed labels where navigation is available.
- **FR-007**: Existing server decisions, input saving, reactions and generic-flow behavior MUST remain intact.

## Out of Scope

- Changing Studio, its API, the Orchestrator or Runner.
- Changing a company's flow or introducing new product or architecture decisions.

## Deployment Context

The optional Studio Web reference client serves authenticated people in a company's deployment and uses the Studio API.

## Critical Invariants

None: this change does not alter the server's authorization, approval or persistence decisions.

## Success Criteria

### Measurable Outcomes

- **SC-001**: Automated tests cover editable, reviewable and finished versions, missing inputs and waiting steps.
- **SC-002**: The configured Prod navigation and a generic flow render correctly.
- **SC-003**: Desktop and mobile light and dark screenshots show the changed screens without horizontal textarea scrolling.

## Assumptions

- Studio continues to decide and validate all actions; this feature only changes presentation.
