# Implementation Plan: GitHub App identity

**Git Branch**: `027-github-app` | **Feature Directory**: `specs/027-github-app` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

## Summary

Each Runner and the Orchestrator independently creates and renews an installation token from its own local App credentials. Preserve the existing explicit fine-grained token mode. The Runner shares its own in-memory provider between Git and CodeHost; the Orchestrator has a separate provider. No component distributes credentials to another.

## Technical Context

**Language/Version**: TypeScript and Bun.

**Dependencies**: Existing runtime cryptography, filesystem and HTTP; no new third-party dependency. A small new workspace package holds authentication shared across the two components.

**Storage**: Private key files on the respective machines; tokens and JWTs only in process memory. No database or durable token cache.

**Testing**: Fast tests for pure validation and fakes, adapter integration tests with disposable keys and local stand-ins, existing contracts, full `bun run check`, and real GitHub proof when the operator supplies the App.

**Critical invariants**: CI-001: sentinel secrets checked against session mounts and all recorded results, facts and logs; deliberately expose a sentinel to prove the test fails. CI-002: mixed configuration and failed refresh tests assert PAT is never used; temporarily enable fallback to prove failure. CI-003: simulate lost remote responses and assert one effect attempt; temporarily retry to prove failure. Restore the behavior after each mutation.

**Target Platform**: Existing Runner and Orchestrator machines, macOS and Linux.

**Constraints**: No untrusted endpoint, redirect, response or subprocess diagnostic may expose a credential. One installation per component. Git operations need enough validity to start; expiration during an operation fails safely, without replaying an uncertain write.

**Scale/Scope**: Existing independently started components and `quatilo up`; one installation per configured component; no staging changes.

## Constitution Check

- I: Pass; repository selection remains workspace configuration.
- II: Pass; no agent approves; review policy is owned by 026.
- III: Pass; this does not change approval or dispatch.
- IV: Pass; deterministic failure, expired and unknown-outcome paths and invariant mutation proofs are required.
- V: Pass; existing merge safety is preserved, without blind retries.
- VI: Pass contingent on tests proving credentials never reach sessions.
- VII: Pass; GitHub remains behind the code host boundary, with no new vendor dependence.
- VIII: Pass; stand-ins and live proof are reported separately.
- IX: Pass; shared package is the smallest code shared across independently running components, avoiding either app importing the other.

The approved App choice replaces the fine-grained-token decision in `docs/architecture/decisions.md` in this feature. Component architecture texts require the maintainer's existing design approval, and conflicting review-policy text remains owned by 026.

## Project Structure

- `packages/github-auth/`: shared protocol and credential provider, with domain validation and time inputs, an adapter for file, signing, HTTP, clock, mutable cache and coalescing, a token-provider port in `src/ports.ts`, fake and contract suite in `src/testing/`, fast and integration contract tests. The adapter receives key reader and clock dependencies; the fake uses a controllable clock. Each caller creates its own provider.
- `apps/runner/src/domain/config.ts` and `code.ts`: mutually exclusive modes and key mount rules. `src/main.ts`: validate resolved key paths, compose the provider once. `src/adapters/git-repositories.ts` and `github-code-host.ts`: acquire a usable credential before each remote command/request. Extend their existing Repositories and CodeHost contracts, fakes and integration suites.
- `apps/orchestrator/src/domain/workspace.ts` and `github.ts`: validate App settings and explicit authentication selection. A filesystem adapter rejects resolved key paths under the workspace or repository. `src/main.ts`: compose its provider from local configuration. `src/adapters/github-code-host.ts`: get credentials for each request and preserve existing CodeHost port, fake and contract tests.
- `apps/cli/src/domain/state.ts`, `src/app/up.ts`, existing Files port, fake and contracts: pass App identifiers and private-key path to the Runner, keeping existing token mode. Neither copy nor expose the private key.
- `docs/architecture/{decisions,runner,runs,overview,orchestrator}.md`, including the package inventory in Decisions, relevant Product credential text, `docs/status/build.md`, examples, package and component `AGENTS.md`, and affected prior contracts: update only what this feature changes, coordinating with 026.

**Ports**: The authentication package's TokenProvider real adapter, fake and common contract suite are tested by `test/token-provider.contract.test.ts` and `test/integration/token-provider.contract.test.ts`. Runner Repositories and CodeHost, Orchestrator CodeHost, and CLI Files retain their existing adapter, fake and contract suites, all extended where behavior changes.

## Design

- The operator configures either existing PAT mode or `QUATILO_GITHUB_APP_ID`, `QUATILO_GITHUB_INSTALLATION_ID` and `QUATILO_GITHUB_PRIVATE_KEY_FILE` in the unmounted workspace `.env`. IDs are decimal; the key path is absolute. Partial or mixed modes fail closed. The standalone Runner instead reads `code.app` with `appId`, `installationId` and `privateKeyFile` from its `config.json`; it does not read App settings from the workspace. `quatilo up` reads the workspace `.env` and writes those non-secret identifiers and the key path, never the private key, to `runner.json`; the Orchestrator reads the same settings from its own workspace `.env`, with no extra CLI arguments. With neither mode preserve existing disabled-code behavior.
- Sign RS256 JWT using the timings in `data-model.md`; exchange it for an installation token. Cache only the token and returned expiry in memory. Before each request or remote Git operation, return a token with at least 15 minutes remaining or refresh; coalesce concurrent refreshes. Invalid or too-short responses and failed renewal fail safely without retrying the exchange within the same operation. Invalidate the cache when identity, key or endpoint configuration changes, or a token is rejected with 401; the failed request is not replayed.
- Send JWTs only to `https://api.github.com` or the existing explicitly configured loopback stand-in endpoint, with redirects disabled. GitHub installation tokens go only to this API endpoint or a repository URL with scheme `https`, hostname exactly `github.com`, default port and no userinfo. No other non-GitHub host receives a credential. The existing configurable API URL also permits loopback addresses for local stand-ins; this is not a general remote endpoint. Never let a redirect receive a credential. App mode refuses SSH network remotes rather than using an unrelated identity; local bare paths remain supported for existing local Git tests. GitHub Enterprise App endpoints are not supported by this feature.
- Resolve private-key paths before validating they are outside repository, workspace, runs, AI credentials, and every session-mounted folder. Read the key at refresh; an already cached token may be used until its refresh threshold, then an unreadable key fails safely. Send the Git token through the process environment only, disable Git redirects, never persist it in Git configuration, arguments or URLs, and sanitize Git/API errors before recording any output. Invalidate a cached App token after a Git authentication failure without replaying that command. Failed exchanges are not cached.
- Test each remote request and Git command separately: Runner's `ls-remote`, fetch and push, PR list/create/reconciliation; Orchestrator PR/status reads, branch update and merge. Do not repeat uncertain write operations.
- The Orchestrator merges only when GitHub permits it, and a refused merge is a value. It does not bypass required reviews. Follow existing attempt recovery behavior without replaying a write solely because its response was lost.
- Merge 026 first, then commit and `bun run feature:sync`; resolve overlapping adapter and documentation changes without changing 026 review policy.

## Complexity Tracking

No constitution exception. The new small shared package prevents duplicate security-sensitive protocol implementations while keeping component processes independent; existing app-to-app imports and a token-distribution service are disallowed alternatives. The approved cross-component App design requires amending the monorepo decision in `docs/architecture/decisions.md` to list the package and its domain, as part of the maintainer-approved plan.
