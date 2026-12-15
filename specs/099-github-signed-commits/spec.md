# Feature Specification: Opt-in GitHub App commit signing

**Feature Directory**: `specs/099-github-signed-commits`\
**Created**: 2026-12-15\
**Status**: Implemented\
**Input**: The pilot's repositories may require verified commits. A workspace maintainer can request that the Runner use GitHub App signing for a service. If the code host cannot preserve the change, the Runner must fail without publishing.

## User Scenarios & Testing

### User Story 1 - Publish a verified commit (Priority: P1)

A workspace maintainer opts a service into GitHub App signing. The Runner publishes the same change it prepared, with a signature GitHub verifies, and proceeds to the usual pull request.

**Why this priority**: A protected base can reject pull requests that introduce even one unverified commit.

**Independent Test**: Run an opted-in code session against a GitHub stand-in, verify exact output and verified server commit, and check that only the artifact branch receives the final update.

**Acceptance Scenarios**:

1. An opted-in supported change produces a commit with the prepared content and ancestry, verified by the code host, without supplying custom authorship or a private signing key to agent sessions.
2. When the code host cannot sign or preserve the result, when verification cannot be confirmed, or when the prepared artifact branch moved, nothing is published to the artifact branch. The Runner reports why.
3. Services without signing retain their existing flow. A service opting into App signing cannot silently fall back to a fine-grained token or an unsigned commit.

### Edge Cases

- An empty change produces no candidate and leaves the artifact branch alone. If the prepared head differs from the existing artifact head, the Runner refuses publication without a verified candidate. A signed candidate may create an artifact branch or advance it by fast-forward. The default unsigned mode retains its existing from-scratch behavior.
- A change that requires ancestry or file representation the API cannot express fails closed.
- A lost response, cancellation or interrupted publishing does not allow an unsigned write or overwrite work published by a newer attempt.

## Requirements

### Functional Requirements

- **FR-001**: A service MAY choose GitHub App signing. The Runner MUST use only the App's installation credentials outside the session for that path.
- **FR-002**: The Runner MUST confirm that the candidate commit is verified and preserves the prepared content and ancestry before publishing it to the artifact's branch. It MUST refuse an unsupported or unconfirmed change.
- **FR-003**: Final publication MUST use the same existing expected-head protection and pull request lifecycle. Signed mode MUST NOT replace a divergent branch.

## Out of Scope

- Signing old branches or commits, adding maintainer signing keys, changing merge methods, enabling repository rules, and publishing temporary branches.

## Deployment Context

- Company Runner and its GitHub App installation; tests use a code host stand-in and local Git repositories. The Runner keeps credentials outside the session.

## Critical Invariants

- **CI-001**: Signing cannot publish a candidate with unknown verification, altered content, different ancestry, or a stale artifact head (FR-002, FR-003).

## Success Criteria

### Measurable Outcomes

- **SC-001**: A supported opted-in change leaves the artifact branch pointing to a host-verified commit matching the prepared change.
- **SC-002**: Verification, content, ancestry and branch mismatch cases leave the artifact branch untouched and report failure without an unsigned fallback.

## Assumptions

- Clarified with the lead: prefer a detached commit through GitHub's Git Database API if it can be verified before any branch update. The live probe reported a verified detached commit; no temporary branch is needed.
