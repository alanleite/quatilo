# Feature Specification: GitHub App identity

**Feature Directory**: `specs/027-github-app`

**Created**: 2026-12-09

**Status**: Implemented

**Input**: Quatilo acts on code repositories through its own GitHub App identity, with independently renewed installation credentials and explicit fine-grained token compatibility.

## Clarifications

### Session 2026-12-09

- Q: How should a component authenticate when its configured repositories belong to different GitHub accounts and therefore need different App installations? → A: One installation per component; repositories outside it fail safely with a clear message. Multiple installations are deferred.
- Q: Who generates and renews the credential used by each component? → A: Each Runner and the Orchestrator independently generate and renew their own token from a private key file on their own machine, outside agent sessions, facts, logs and the database.

## User Scenarios & Testing

### User Story 1 - Act as the company's app (Priority: P1)

An operator configures the company's app installation so the Runner can prepare and publish code and the Orchestrator can read and merge pull requests without acting as the operator.

**Why this priority**: A separate identity lets an eligible person approve a pull request the app opened when repository rules require it.

**Independent Test**: Configure an installation against a controlled code host and exercise the Runner and Orchestrator through their code-host boundaries.

**Acceptance Scenarios**:

1. **Given** valid app installation credentials and access to a repository, **When** a Runner prepares and publishes a code change, **Then** its remote Git and pull request operations authenticate as the app installation.
2. **Given** the same installation, **When** the Orchestrator reads a pull request, updates its branch or merges it, **Then** it authenticates as the app installation and respects repository rules.
3. **Given** multiple components or Runners, **When** they access the code host, **Then** each obtains its own installation credential without requiring another component.

### User Story 2 - Keep working when credentials expire (Priority: P1)

The operator can run work longer than the lifetime of a code-host credential without manually replacing it.

**Why this priority**: Code work and merge waits can outlast a short-lived installation credential.

**Independent Test**: Control credential expiry and the code host's responses, then observe credentials used on successive operations.

**Acceptance Scenarios**:

1. **Given** a valid installation credential approaching expiry, **When** another remote operation begins, **Then** the component obtains a fresh credential before the operation.
2. **Given** a missing, invalid or revoked app credential or an unavailable code host, **When** a component cannot obtain a usable installation credential, **Then** it reports a safe failure and does not switch to another identity.
3. **Given** an operation whose outcome is unknown, **When** authentication or connectivity fails, **Then** the component does not blindly repeat an effect.

### User Story 3 - Keep existing installations working (Priority: P2)

An operator who explicitly configures an existing fine-grained token can continue to use it.

**Why this priority**: Existing installations should not silently stop working during migration.

**Independent Test**: Run code-host operations with the existing token configuration and verify the same behavior as before.

**Acceptance Scenarios**:

1. **Given** an explicitly configured fine-grained token and no app credentials, **When** the Runner or Orchestrator uses the code host, **Then** it uses that token.
2. **Given** invalid or ambiguous credential configuration, **When** code-host access is requested, **Then** access fails safely without silently selecting a different identity.

### Edge Cases

- Concurrent operations request a token near expiry.
- An installation is missing access to one declared repository.
- A credential expires during a long-running Git operation.
- The app key is missing, malformed, inaccessible or replaced; the token response is invalid or expires too soon.
- Secret-bearing errors must not expose secrets in any observable output.

## Requirements

### Functional Requirements

- **FR-001**: The Runner MUST authenticate remote Git and pull request operations as the configured GitHub App installation.
- **FR-002**: The Orchestrator MUST authenticate code-host operations as the configured GitHub App installation.
- **FR-003**: Each Runner and the Orchestrator MUST independently obtain and renew its own installation credential from its configured App ID, installation ID and local private key, without a central credential service.
- **FR-004**: Components MUST obtain a usable credential before each remote operation and renew it before expiry, including under concurrent requests; failed renewal MUST fail safely.
- **FR-005**: The private key and installation credentials MUST remain outside agent sessions, work items, facts, results, evidence, database rows and logs. The private key MUST stay in a local private file outside the repository and session-mounted folders.
- **FR-006**: The existing fine-grained token configuration MUST remain an explicit alternative, without automatic fallback between authentication modes.
- **FR-007**: Missing, ambiguous or invalid configuration, revoked access and malformed credential responses MUST produce a safe actionable failure without revealing secrets.
- **FR-008**: Unknown outcomes of remote effects MUST NOT be blindly retried.
- **FR-009**: The operator MUST be able to configure the app mode for both independently started components and `quatilo up`.
- **FR-010**: The feature MUST respect repository permissions and protections; it MUST NOT grant a bypass or automatically approve pull requests.

### Key Entities

- **App installation**: The company-authorized GitHub App and installation identifiers, private key and repositories it may access.
- **Installation credential**: A short-lived credential scoped to an installation and its expiry, independently obtained by a component.
- **Fine-grained token**: The existing explicit alternative identity and its repository permissions.

## Out of Scope

- Changes to the definition of critical change, required review behavior or the Constitution, owned by feature 026.
- A central credential distribution service, GitHub App registration or installation automation, and staging deployment.
- GitHub Checks API and permissions to change workflow files.
- Multiple installations per component and staging workspace synchronization infrastructure.

## Deployment Context

- Runners and Orchestrator run on company-controlled machines and reach GitHub and their configured repositories. Operators provision local credentials; isolated agent sessions may edit code but must not receive code-host secrets.
- Tests use controlled stand-ins and disposable resources; a real GitHub App proof requires the operator to provide an installed App and its private key securely.

## Critical Invariants

- **CI-001**: No app private key or installation credential reaches an agent session or recorded output (FR-005).
- **CI-002**: Failed app authentication never silently uses a different identity (FR-006, FR-007).
- **CI-003**: An unknown remote effect is not blindly repeated (FR-008).

## Success Criteria

### Measurable Outcomes

- **SC-001**: Deterministic tests demonstrate successful Runner and Orchestrator operations with installation credentials and renewal past expiration.
- **SC-002**: Deterministic tests demonstrate safe failure for missing, invalid, revoked, expired and malformed credentials and unavailable authentication.
- **SC-003**: Deterministic tests verify secrets do not enter sessions or recorded output and that no failed app authentication falls back to a token.
- **SC-004**: The existing explicit token mode passes its existing behavior tests.

## Assumptions

- One installation covers the repositories configured for a component; repositories outside it fail safely with a clear message.
- The operator supplies credentials and repository access outside Quatilo, and the code host enforces branch protection.
- Feature 026 lands first; its review policy remains untouched by this feature.
