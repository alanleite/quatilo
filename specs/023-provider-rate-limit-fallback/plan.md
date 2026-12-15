# Implementation Plan: OpenCode Go usage-limit fallback

**Git Branch**: `023-provider-rate-limit-fallback` | **Feature Directory**: `specs/023-provider-rate-limit-fallback` | **Date**: 2026-12-08 | **Spec**: [spec.md](spec.md)

## Summary

The Runner's existing domain mapping omits the actual OpenCode Go usage-limit type. Map `provider.go-limit` to the existing `usage-limit` reason, without changing retries or other error types. Prove the run switches with the observed structured error, and correct the architecture and status pages.

## Technical Context

- TypeScript and Bun, the existing Runner and OpenCode image; no new dependencies or storage.
- Tests: Runner fast tests using its existing AgentSession fake and the full `bun run check`.
- CI-001: add a run-step regression with the observed error, run it before and after the mapping, and assert one switch, the usage-limit reason and the resulting model.
- Constraints: no new policy, options, external effects or changes to staging; preserve the existing 30-second retry behavior for existing retryable types.

## Constitution Check

- I, II, III and V: not applicable; no company process, approval or production rollout behavior changes.
- IV: pass; deterministic tests cover the failed main call, exhaustion and non-provider errors.
- VI: pass; no session access or isolation change.
- VII: pass; this recognizes an existing OpenCode error, without making a provider mandatory.
- VIII: pass; staging evidence is identified by hash, and test limitations are reported.
- IX: pass; one existing mapping, no new abstraction or dependency.
- Owner: Runner. Existing decisions and `docs/architecture/code.md` apply. No cross-cutting technology is added. These gates still pass after design.

## Project Structure

- `apps/runner/src/domain/provider.ts`: pure provider-error mapping.
- `apps/runner/test/app/fallback.test.ts` and `test/domain/provider.test.ts`: regressions and existing failure cases.
- `docs/architecture/runner.md` and `docs/status/build.md`: correct the documented error classification and evidence.
- Ports: none added or changed; AgentSession's existing adapter, fake and contract remain unchanged.

## Complexity Tracking

None.
