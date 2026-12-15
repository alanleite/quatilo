# Feature Specification: Runner session previews

- **Feature Directory**: `specs/077-runner-preview`
- **Created**: 2026-12-15
- **Status**: Implemented

## User Scenarios & Testing

### User Story 1 - Inspect the app during the session (Priority: P1)

As an engineer, I want an execution's session to open its running app in a disposable browser so it can see its own changes before the step ends.

**Independent Test**: Run a disposable session container whose app returns an identifying page, open its assigned URL from the disposable browser pool, then verify the URL stops answering after removal.

1. **Given** a session step that declares app ports and a Runner that enables previews, **when** the session starts an app on a declared port, **then** its browser can visit the URL the session receives for that port.
2. **Given** concurrent sessions using the same app port, **when** both are live, **then** each URL reaches its own app.
3. **Given** an ordinary step or old request without a preview declaration, **when** it runs, **then** the Runner adds no exposure or preview URLs.
4. **Given** a preview session, **when** the Runner ends it, **then** the mapping is removed with its container, including on failure and cancellation.

### Edge Cases

- Refuse a malformed port list, including duplicates and the Runner's reserved control port.
- Refuse a preview request before starting a container if the Runner does not enable previews. If the publish or URL handoff fails, do not start the session; clean up any container already created.

## Requirements

### Functional Requirements

- **FR-001**: Workspace authors MUST be able to declare preview ports on an execution's individual session step. The Orchestrator MUST preserve the declaration when it records the execution and requests the session. It MUST reject invalid declarations.
- **FR-002**: The Runner MUST require explicit operator configuration for a preview, publish exactly the declared ports on ephemeral host ports bound only to its configured private LAN address, and keep the session control port on loopback.
- **FR-003**: The Runner MUST make the exact URL of each published port available in the session environment before the session runs. A missing or unverified mapping or failed environment handoff MUST fail startup.
- **FR-004**: The Runner MUST leave steps without previews unchanged and remove preview exposure as part of existing container cleanup, including after cancellation, startup failure or crash recovery.
- **FR-005**: The Runner architecture MUST explain LAN exposure and mitigation. The workspace's browser skill MUST explain how to open the URL during a session.

## Out of Scope

- Public access, reverse proxy, TLS or authentication supplied by Quatilo.
- A Studio preview UI, Studio flow-round configuration, dynamic port changes, HTTP readiness checks or automatic browser leases.
- Changing the Runner's outbound network policy, enabling preview in an existing production execution, or deploying the feature.

## Deployment Context

- An operator opts in on the Docker host's trusted LAN. Any client able to route to the selected address may connect to a live preview; it serves disposable data. The acceptance proof uses the disposable browser pool and a disposable container, with no production configuration, services, credentials or model calls.

## Critical Invariants

- **CI-001**: A preview cannot publish the session-control port or fall back to an unconfigured or wildcard bind (FR-002).
- **CI-002**: Ending a preview removes its published endpoint (FR-004).

## Success Criteria

### Measurable Outcomes

- **SC-001**: With two declared app ports, the app receives both assigned URLs, concurrent runs get different bindings, and a real HTTP request gets the session app's response. A disposable Chrome browser renders an identifying response.
- **SC-002**: Tests observe only the declared LAN bindings, with control on loopback, and no LAN bindings or preview URLs for an ordinary session. Invalid or disabled preview requests do not start a session.
- **SC-003**: The preview URL stops answering after the container is removed; a failed publish or handoff never starts the app and leaves no container once the Runner cleans up.

## Assumptions

- The skill starts its app listening on the declared container port. The preview is useful only while the app and its session are running.
- The operator owns the bind address, routing and firewall policy. The private binding does not identify the calling browser or user.
- The behavior is decided in [Runner architecture](/architecture/runner#session-previews).

## Clarifications

### Session 2026-12-15

- The approved workspace declaration is per execution `session` step, not a flow-wide default. `run-step` can use the same request field directly.
- The approved exposure is TCP on the configured LAN address only, with no change to the session's hardened container or to the control listener.
