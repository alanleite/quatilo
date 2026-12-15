# Feature Specification: OpenCode Go usage-limit fallback

**Feature Directory**: `specs/023-provider-rate-limit-fallback`

**Created**: 2026-12-08

**Status**: Implemented

**Input**: Correct the approved provider fallback of spec 018 for the observed OpenCode Go weekly usage limit, without new configuration or policy.

## User Scenarios & Testing

### User Story 1 - Continue after the provider's usage limit (Priority: P1)

The Runner moves a main session to its configured fallback when OpenCode reports that OpenCode Go's usage limit has been reached, preserving the work and recording what ran as in spec 018.

**Why this priority**: A weekly provider limit stopped three staging attempts despite a configured fallback.

**Independent Test**: Reproduce the recorded OpenCode error in deterministic tests and verify one switch and a successful run on the fallback.

**Acceptance Scenarios**:

1. **Given** a configured fallback and the main session failed with the recorded `provider.go-limit` error, **When** the Runner reads the failure, **Then** it switches once in the same attempt, records `usage-limit`, and can succeed on the fallback.
2. **Given** no usable fallback or a provider failure after switching, **When** the same usage-limit signal occurs, **Then** the run ends `provider-failed` as in spec 018.
3. **Given** an unrelated error or a short retry of a retryable error, **When** the Runner reads it, **Then** its existing behavior does not change.

### Edge Cases

- The prior error remains in the session after resuming: only the fallback's new messages count.
- Child sessions do not switch models.

## Requirements

### Functional Requirements

- **FR-001**: The Runner MUST recognize OpenCode's observed `provider.go-limit` as a provider usage-limit signal when the main session fails with it, and apply spec 018's existing fallback behavior.
- **FR-002**: The Runner MUST retain spec 018's behavior for all other errors, retries, recording and fallback exhaustion.
- **FR-003**: A deterministic regression test MUST use the recorded error's type, status, message and retry interval and fail without the correction.

### Key Entities

- **Provider signal**: the structured error recorded on the main session, as in spec 018.

## Out of Scope

- New fallback policy, configuration, provider error heuristics, or switching child sessions.

## Deployment Context

- Runner sessions run in the pinned OpenCode image on the company's machines, with configured OpenCode Go and OpenRouter provider credentials.

## Critical Invariants

- **CI-001**: A provider usage-limit failure with a usable fallback switches at most once in the same attempt and reports what ran (FR-001, FR-002).

## Success Criteria

### Measurable Outcomes

- **SC-001**: A regression test with the recorded 429 error fails before the fix and succeeds afterwards, showing the fallback and its reason.
- **SC-002**: Existing failure and retry tests continue to pass.

## Assumptions

- The observed `provider.go-limit` is OpenCode's usage-limit classification, not an invalid request or model answer. The original spec 018 list omitted this real classification.
