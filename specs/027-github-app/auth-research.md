# GitHub App authentication research

This research was collected before the Runner credential decision. The approved decision and implementation plan are in [spec.md](spec.md) and [plan.md](plan.md).

## GitHub protocol

- An app authenticates with an RS256-signed JWT. Its `iat` is recommended 60 seconds in the past, its `exp` must be at most ten minutes in the future, and its `iss` is the App ID or client ID.
- The JWT is exchanged by `POST /app/installations/{installation_id}/access_tokens` for a token and an expiry. GitHub says the token expires after one hour; the implementation must use the returned expiry, not assume the token's length or format.
- Sources: [GitHub JWT documentation](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-json-web-token-jwt-for-a-github-app) and [installation tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app).

## Existing Orchestrator boundary

- `apps/orchestrator/src/main.ts` reads its workspace options and `.env` through the workspace port for each code-host settings request and constructs the GitHub adapter.
- `apps/orchestrator/src/adapters/github-code-host.ts` handles the code host's requests, using the supplied token; `problems()` checks for the existing token and declared repository addresses.
- The integration stand-in checks bearer authorization and returns controlled responses. It does not currently implement an app JWT exchange.
- Authentication failures must be returned as safe values, without including a key, JWT, token, raw remote response or arbitrary exception text in output.
- The stand-in URL is configurable. A production configuration must not send an app JWT to an untrusted endpoint; the plan needs an explicit test-only local-stand-in strategy and to preserve the existing security boundary.
- Secret configuration must not leak into scripts, sessions, facts, evidence or diagnostic errors. Both app and fine-grained-token configuration present at once must fail, not choose or fall back.

## Validation needed

Exercise signature verification with a generated throwaway key; exchange, expiry and clock-skew boundaries; concurrent refresh; malformed, short-lived and missing token responses; 401/403/429, network failure, invalid key and denied repository; secret-free failures; and no blind retry of an operation whose outcome is unknown. An actual App proof remains separate and needs the operator's credentials.
