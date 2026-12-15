# Feature Specification: GitHub merge policy per service

**Feature Directory**: `specs/098-github-merge-policy`  
**Created**: 2026-12-15  
**Status**: Ready for implementation  
**Input**: The pilot's GitHub rules must still govern reviews and the service needs to select its permitted merge method.

## User Scenarios & Testing

### User Story 1 - Require repository review (Priority: P1)

The company's repository administrator requires reviews in the base branch ruleset. The execution waits for the required approval and resumes when GitHub allows it.

**Why this priority**: The company's decision about human review must hold even if the merging credential can perform ordinary repository writes.

**Independent Test**: Report required review and then approval for the same ready pull request through the stand-in; observe no merge until review clears.

**Acceptance Scenarios**:

1. Required review or changes requested hold an otherwise ready pull request without spending the merge timeout.
2. After approval the Orchestrator still requires the other checks. Only an eligible pull request can be merged.

### User Story 2 - Select the merge method (Priority: P1)

A workspace maintainer chooses merge commit, squash or rebase for each service that needs an explicit method.

**Why this priority**: The repository may forbid the default merge commit.

**Independent Test**: Choose squash on a squash-only service; inspect the outgoing request. Choose a disabled method and verify there is no merge attempt or fallback.

**Acceptance Scenarios**:

1. A valid configured method is sent when the repository and target branch rules allow it.
2. A disabled method or unavailable policy yields a reason, with no merge attempt under that configuration.
3. Omitting the setting preserves the current GitHub default. Unsupported setting names fail workspace validation.

### Edge Cases

- Rules or head may change between read and merge. GitHub remains authoritative and the merge request names the observed head.
- A merge already issued is reconciled as before; reading policy does not make an unknown write safe to repeat.

## Requirements

### Functional Requirements

- **FR-001**: Preserve the existing GitHub required review wait. Document that requiring human PR approval is a repository ruleset configuration, with the merging App subject to the rules.
- **FR-002**: A service MAY select `merge`, `squash` or `rebase`. An invalid value MUST be rejected and an omitted value MUST preserve the host default.
- **FR-003**: The Orchestrator MUST check the chosen method against the repository policy and active rules of the target branch before issuing a merge with that method. It MUST report unknown or incompatible policy and never silently choose a different method.
- **FR-004**: The code host MUST still enforce its rules at merge; Quatilo MUST use the same merge endpoint with the expected head and, only when configured, the method.

## Out of Scope

- Workspace-configured human review, altering repository rules, approval submission, merge queue orchestration, operator use of a ruleset bypass, and commit signing.

## Deployment Context

- Company's Orchestrator uses its own GitHub App or explicit fine-grained credential; tests use local stand-ins. GitHub is the existing code host adapter.

## Critical Invariants

- **CI-001**: Required reviews or requested changes cannot be bypassed by a clean aggregate (FR-001); a disallowed explicit method issues no merge write (FR-003).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Captured stand-in requests show no merge during a review wait, then one merge with an expected head after approval and required checks.
- **SC-002**: Each supported method reaches the host only when allowed. Policy refusal or failed read leaves no merge write; absent configuration preserves the current request.

## Assumptions

- The maintainer confirmed there is no new workspace approval switch or constitution amendment. A company that wants the gate uses a GitHub branch ruleset and grants the App no exemption.
