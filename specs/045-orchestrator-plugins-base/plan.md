# Implementation Plan: Orchestrator plugin foundation

**Git Branch**: `045-orchestrator-plugins-base` | **Feature Directory**: `specs/045-orchestrator-plugins-base` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

The Orchestrator owns five capability contracts. It validates a workspace registry before reading facts, loads each selected package in a separate Bun process with a clean environment, validates each request and response, and returns typed holds on uncertainty. An independently installed example and reusable conformance kit prove the boundary. The lead, acting under the maintainer's delegated approval for this goal, authorizes proposing the amendment of the scripts-only rule in `docs/architecture/decisions.md`, `docs/product/concepts.md` and related pages: capability plugins and company execution scripts coexist, and the workspace may contain `plugins/` and installed packages.

## Technical Context

**Language/Version**: TypeScript and Bun, as decided in `docs/architecture/decisions.md`.

**Primary Dependencies**: Existing Zod, Bun and YAML support.

**Storage**: Workspace registry and existing unversioned `.env`; no new persistence.

**Testing**: Synthetic pure-domain tests and real-process adapter integration tests; independent checks and integration suite.

**Critical invariants**: CI-001 tests deliberately malformed, missing and stale responses and timeout, then mutation-checks the safe hold. CI-002 executes two plugins with distinct variables and mutation-checks filtering.

**Target Platform**: The company's Bun host on macOS or Linux.

**Project Type**: Orchestrator component with a public plugin contracts package.

**Performance Goals**: Existing check budgets: 60 s fast and 480 s full and integration.

**Constraints**: No production credentials or real provider network in tests. Workspace providers are trusted and are not filesystem or network sandboxed.

**Scale/Scope**: Five contracts and a generic host; no launch control loop or capability-specific implementations.

## Constitution Check

- I: Pass. The company chooses providers and execution scripts.
- II: Pass. Providers do not decide or approve.
- III: Pass. No change to approved-work enforcement.
- IV: Pass. Tests prove invalid or uncertain results hold; launch persists facts later.
- V: Pass. Operation identifiers and observation operations allow reconciliation; unknown effects are not blindly retried.
- VI: Not applicable to plugin processes as agent sessions; no filesystem or network isolation is claimed.
- VII: Pass. The independent example proves the public interface with no vendor.
- VIII: Pass. Tests distinguish synthetic and process-level evidence.
- IX: Pass. A process boundary and shared package are needed for environment separation and independent providers.

The Orchestrator owns loading and validation. The existing `@quatilo/contracts` package holds the public schemas and conformance kit, satisfying the pure-layer import allowlist. The site states the design; Status states what this PR actually implements. Post-design check: the same assessments apply.

## Project Structure

```text
packages/contracts/src/domain/             versioned capability schemas and safe result types
packages/contracts/src/testing/            reusable conformance kit
apps/orchestrator/src/domain/              registry validation and outcome interpretation
apps/orchestrator/src/ports.ts             capability host port
apps/orchestrator/src/adapters/            workspace package and child-process host
apps/orchestrator/src/testing/             fake host and common port suite
apps/orchestrator/src/main.ts             validate registry before starting fact reader
examples/third-party-plugin/              standalone example package, not a Quatilo package
docs/                                     product, architecture and status
```

**Ports**: The capability host is a function record with an in-memory fake, a child-process adapter and a shared contract suite. Its fake runs in fast tests; the real adapter runs in integration tests. The workspace registry is read at startup by its adapter and parsed in the domain.

**Structure Decision**: Public plugin contracts use the existing allowed `@quatilo/contracts` package, with a `./testing` entry for its reusable kit. The Orchestrator imports it by name and never imports a provider in its domain or application. Provider processes are composed only at the edge.

## Complexity Tracking

No constitution violation is proposed.
