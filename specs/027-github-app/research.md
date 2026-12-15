# Research

## Authentication

**Decision**: Each process signs its own short-lived RS256 JWT and exchanges it for an installation token, caching only in memory until a safe refresh is needed. Use the returned expiration and coalesce concurrent refreshes.

**Rationale**: GitHub's [JWT](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-json-web-token-jwt-for-a-github-app) and [installation token](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app) documentation specifies the signature and exchange, a maximum JWT lifetime of ten minutes, and one-hour installation tokens. GitHub says installation-token formats can vary.

**Alternatives**: A token distributor creates another service and secret channel; static installation tokens expire. Both are rejected.

## Reuse and isolation

**Decision**: A small shared package implements authentication once; each component instantiates it locally.

**Rationale**: Read-only research found that Runner Git and CodeHost both need a token, while Orchestrator has a separate CodeHost adapter. The architecture forbids app-to-app imports. A shared package avoids duplicated signing and expiry logic without centralizing runtime operation.

**Alternatives**: Duplicate security-sensitive logic in both apps; have an app expose a service; rejected for drift or prohibited coupling.

## Configuration and network safety

**Decision**: Explicit mutually exclusive App and PAT modes; private key file outside all mounted folders, checked after resolving links. Allow only trusted API and Git destinations, and no credential forwarding on redirect.

**Rationale**: Existing API URLs are configurable; Runner Git supports HTTPS, SSH and local paths, and its current adapters obtain one credential for multiple operations. Safe App identity requires per-operation acquisition and an explicit restriction against silently using SSH identities or sending secrets to other hosts.

**Alternatives**: Keep a static file refreshed externally or reuse a token for an entire run; both risk expiry or silently operating as another identity.

## Evidence and limitations

Two parallel read-only investigations reviewed existing Runner, Orchestrator and CLI paths and independently identified destination, error redaction, concurrent refresh and unknown-effect risks. No code or real App has been tested. A real App proof is a separate final task after the operator provisions credentials.
