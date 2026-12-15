# Implementation Plan: Synthetic test harness

**Git Branch**: `035-synthetic-tests` | **Feature Directory**: `specs/035-synthetic-tests` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

## Summary

Keep the real Runner, its OpenCode HTTP adapter, OpenCode itself, Docker and PostgreSQL. Replace only the model provider with a local scripted provider inside a test-only image based on the pinned OpenCode image. It serves the OpenAI-compatible protocol and returns deterministic tool calls, failures and final answers. Test-only Docker tooling connects the session to an internal network and exposes its OpenCode server through a dedicated relay. Neither the Runner's container spec nor production networking changes. Never use real provider credentials or a real provider in any test during this work.

## Technical Context

- **Language and runtime**: TypeScript and Bun; shell for the image entrypoint.
- **Dependencies**: the pinned OpenCode image, existing Bun and Docker, PostgreSQL; no new production dependency.
- **Storage**: disposable PostgreSQL and test directories. No real credentials are mounted.
- **Testing**: the existing adapter contract and process end-to-end tests, driven by the scripted provider; deterministic checks and `bun run check`.
- **Critical invariants**: CI-001: a guard rejects any non-test provider and session containers have no external route; test with a forbidden provider, ambient sentinel credentials and a deliberate network probe, then break each guard and observe failure. Mutations use only fake credentials and unreachable or loopback probe targets, breaking one guard at a time; never point at a real provider. CI-002: run the existing in-container access probe and demonstrate that making a protected mount writable makes its assertion fail; restore the mount.
- **Platform**: developer machines and CI with Docker. Session image is built locally for the Docker host architecture and never pulled at run time.
- **Budgets**: 60 seconds fast, 480 seconds full; retain existing test coverage, report measured time.

## Constitution Check

- I, II, III, V: not applicable; no product behavior or approval rules change.
- IV: pass if the existing behavior, failure assertions and critical-invariant mutation proofs pass deterministically.
- VI: pass only if the real container runs the existing effective-access probes, including mounts, Git/token boundary, identity and limits.
- VII: pass; a test-only stand-in introduces no production provider requirement.
- VIII: pass only with synthetic evidence identified as such; it does not prove live provider behavior.
- IX: pass; the scripted provider and test-only relay exist only because the actual OpenCode adapter and its tool and child-session integration must remain exercised with blocked session egress. The simpler in-process fake or fake OpenCode server would lose that evidence.

Studio owns flow behavior, Orchestrator execution behavior and Runner session execution; no ownership or product code changes. PostgreSQL and container adapters remain real. No public API or persistent data model changes. Existing ports, real adapters, fakes and contract suites stay unchanged except tests where necessary to use scripted provider outcomes.

## Project Structure

- `apps/runner/test/integration/`: fixture image/provider, setup and existing Runner integration suites.
- `apps/runner/test/fixtures/workspace/`: synthetic provider configuration and fixture scripts/skills.
- `apps/studio/test/integration/studio.e2e.test.ts`: use the same isolated scripted sessions, retain API and process assertions.
- `scripts/`: test image/network lifecycle and paid-ledger removal or disconnection, as needed.
- `AGENTS.md`, workspace instructions, `docs/contributing/how-we-work.md`, `docs/status/build.md`, `.opencode/skills/quatilo-verify/`: update outdated guidance.
- `specs/035-synthetic-tests/`: spec, research, validation guide and task evidence.

**Ports**: None added or changed. The Runner's existing AgentSession port keeps its OpenCode adapter, fake, shared contract and both contract tests.

## Design and validation

1. Build a test-only image from the pinned OpenCode image with a scripted provider bound to container loopback. OpenCode binds its container interface; only the test relay publishes to host loopback. Restrict accepted models, requests and tool scripts; append unexpected or exhausted-script requests to a test-visible mounted file, and assert it empty after every scenario even if OpenCode falls back. Expected scripted failures are not unexpected requests. Use the real OpenCode HTTP API, model switching and tool execution.
2. Provide the fake provider configuration and dummy keys in test workspaces; script success, child agents, permissions, questions, waits, 401/invalid responses, fallback and failure cases. Test-only Docker command tooling on the PATH of all Runner processes, including those started by `quatilo up`, routes sessions through a uniquely named internal network per test run and a dedicated relay per session attached to that network and the host-facing network. On `docker run` it substitutes the test image, creates the relay, and translates the Runner's `docker port` lookup to its host-local published port. Except for the image, network, test ownership label and test-visible provider log mount, preserve every Docker argument and verify it in tests; the original protected mounts remain unchanged. The tooling removes relays and networks on failure or interrupt and limits leak cleanup to the test run's labels. The no-model container contracts run without the wrapper. No production code changes. Ensure host sentinel credentials never enter the container. The test command builds the source-hashed image for the image architecture before running tests, includes build time in its budget, and verifies startup. Verify provider allowlisting, the relay and blocked session egress; missing isolation fails closed.
3. Preserve the meaningful checks in Runner contract, `run-step`, `serve`, Studio e2e, and the real no-model `run-as-user`/container contracts. Document each changed model-specific assertion and the external-provider claim that synthetic tests cannot establish. Keep local Git, code host stand-in, Docker and disposable PostgreSQL.
4. Remove the paid ledger and all provider credential requirements from the gate. Search for stale environment names and ledger references, update current guidance and Status, and retain historical spec evidence as history. Execute only synthetic focused checks and the full gate, capture timing, run invariant mutation proofs, and review changed site pages visually.

## Complexity Tracking

No constitution violation. The test-only provider, image, relay and network isolation are necessary to retain the real OpenCode adapter and container behavior while preventing paid or nondeterministic calls; a fake AgentSession or HTTP server would not verify OpenCode integration. These are test fixtures using the already-decided testing stack, not a new cross-cutting product technology; no change to `docs/architecture/decisions.md` is required.
