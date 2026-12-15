# Implementation Plan: Independent test suites

**Git Branch**: 980-test-suite-isolation | **Feature Directory**: `specs/980-test-suite-isolation` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

## Summary

Classify test files by `integration` directory. Run the remaining synthetic tests in the local check; run integration files with the existing isolated Runner and database harness in a separate command. Extend deterministic architecture checks to reject infrastructure use in synthetic tests. Keep the existing disabled CI workflow and run both commands there. Document the temporary integration gap.

## Technical Context

**Language/Version**: TypeScript and Bun, already decided.

**Primary Dependencies**: Existing Bun and TypeScript tooling; no new dependency.

**Storage**: PostgreSQL only for integration tests.

**Testing**: Synthetic tests without infrastructure; integration tests against adapters and existing end-to-end harness. Prove the complete `bun run check` with a Linux container without network or a Docker socket.

**Critical invariants**: CI-001: planted direct network, database and Docker imports or calls fail the guard; CI-002: compare the discovered test-file sets with the old suite and prove an omitted integration file fails the partition test.

**Target Platform**: Local macOS or Linux, including isolated Runner sessions; GitHub Actions when enabled.

**Project Type**: Repository development harness.

**Performance Goals**: The fast check has a 60-second budget, the synthetic gate 480 seconds, and integration 480 seconds.

**Constraints**: No real provider call, no network in the synthetic suite, no CI activation.

**Scale/Scope**: All test files in apps, packages, scripts and repository tooling.

## Constitution Check

- I, II, III, V, VI: Not applicable; no product behavior changes.
- IV: Pass: deterministic checks and tests cover classification and failures.
- VII: Pass: no new dependency or hosted service requirement for the local gate.
- VIII: Pass: measure and report each suite independently, documenting the CI gap.
- IX: Pass: reuse the existing test harness and folder convention.

Rechecked after design: same result. This is development harness behavior, not a product component. No new cross-cutting product technology or ports.

## Project Structure

- `scripts/`: test classification, guard, runners, check registry and tests.
- `apps/*/test/`, `packages/*/test/`: reclassify any infrastructure test outside integration folders.
- `.github/workflows/check.yml`: disabled workflow runs both suites.
- `AGENTS.md`, `.opencode/skills/quatilo-review/SKILL.md`, `docs/contributing/`, `docs/status/`, constitution: current governance and status.
- `specs/980-test-suite-isolation/`: design and evidence.

**Ports**: None. Existing application ports and adapter contract tests remain unchanged.

The registry runs `test` in the synthetic gate and `test:fast` in the fast
check. Both select the synthetic partition; the latter also skips `docs:check`.
`test:integration` is a separate command and never runs in either local check.
The guard follows relative imports from synthetic tests, bans direct database,
Docker and network clients and network calls, including loopback; it is not a
security sandbox.

## Complexity Tracking

None.
