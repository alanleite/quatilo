# Implementation Plan: The workspace's default and fallback model

**Git Branch**: `018-workspace-models` | **Feature Directory**: `specs/018-workspace-models` | **Date**: 2026-12-08 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/018-workspace-models/spec.md`

## Summary

The workspace gets one `models.yaml` with a default and a fallback model, each with an optional thinking. Its schema, validation and the rule that resolves a step's models live in `packages/contracts`, so Studio and the Orchestrator resolve the same way. Studio puts the primary and the fallback in every round's request; the Orchestrator reads them at every session-step dispatch and ends the run as a setup failure if they are invalid; `studio.yaml` loses its model. The Runner creates the main session with the request's model and thinking (OpenCode's variant), watches the main session's provider errors as OpenCode classifies them, and on a provider signal moves the same session to the fallback within the attempt: it interrupts a call waiting for a long retry, switches the model and sends one resume message with an id it chose. A second signal, or no usable fallback, ends the run `failed` with `provider-failed`. Every result says in `ran` what the main session ran on, a `run.model-fallback` fact marks the switch, Studio keeps `ran` with each version and answers it, the web app shows it on the version, and the dashboard shows each run's model and marks a fallback. Research R1 to R9 hold the evidence from the pinned image and each choice.

## Technical Context

**Language/Version**: TypeScript and Bun (see `docs/architecture/decisions.md`)

**Primary Dependencies**: existing only: Zod 4 and js-yaml; OpenCode 2.4.5's HTTP API in the pinned image.

**Storage**: PostgreSQL: one nullable column, `quatilo.versions.ran`; the schema is recreated until the first release.

**Testing**: fast tests for the models rule (contracts), the provider signal and the switch (Runner domain and `runStep` with the AgentSession fake), Studio's request and refusals, the API answer, the web app's rendering from recorded answers and the dashboard's board; the AgentSession contract suite on the fake and, with no paid call, on the pinned image; one paid `run-step` end-to-end run on the `refused` provider falling back to OpenRouter.

**Critical invariants**:

- CI-001 (no fallback on a non-provider error): `apps/runner/test/domain/provider.test.ts` and `test/app/fallback.test.ts`; proof: map `provider.invalid-output` to a reason and see both fail.
- CI-002 (at most one switch, new attempt on the primary): `test/app/fallback.test.ts`; proof: drop the `onFallback` check and see the second-signal test switch again and fail.
- CI-003 (the resume message is never added twice): `test/app/fallback.test.ts` with a fake whose resume reports unknown arrival; proof: resend without the arrival check and see the test count two messages.
- CI-004 (`ran` says it fell back): `test/app/fallback.test.ts` and `test/domain/result.test.ts`; proof: build `ran` from the request's model and see them fail.

**Target Platform**: macOS and Linux with Docker, as the Runner today.

**Project Type**: the Runner and Studio services, the Studio web app, the dashboard (a developer tool) and the shared contracts.

**Performance Goals**: none new; each snapshot adds one read of the main session's last 10 messages; if a full window omits the resume, the existing paginated history establishes its boundary.

**Constraints**: a switch keeps the attempt; the paid ledger stays under its ceiling of 60.

**Scale/Scope**: one file, about 15 source files changed across five workspaces, and the docs.

## Constitution Check

- I. Platform, Not Methodology: pass. The models are workspace configuration; no model or provider is in code, the example workspace included only as an example.
- II. AI Builds, People Decide: pass. A fallback changes which model writes a version, never who approves it.
- III. Only Approved Work Runs: pass. The work item records the primary and the fallback asked for; the result and a fact record what ran and when it switched (records sufficient to reconstruct).
- IV. Deterministic Validation; Unknown Is Not Success: pass. An unknown error never falls back; a switch whose message's arrival is unknown makes the run lost; failure paths are tested with fakes (each signal, each non-signal, both failing, switch refused, unknown arrival).
- V. Safe Effects in Production: not applicable; no production effect.
- VI. Isolated, Least-Access Agent Sessions: pass. The fallback's provider must already be in the credentials folder, as every provider the workspace uses; nothing new is mounted.
- VII. Open, Vendor-Neutral and API-First: pass. Signals are OpenCode's classification, the same for every provider; Studio's API answers what ran, and the web app reads it there.
- VIII. Evidence Over Claims: pass. R1 records the probe on the pinned image; the paid proof is one real refusal by OpenRouter; what stays unverified (OpenCode Go's real 5-hour answer, a subagent's failure) is listed in Build status.
- IX. Simplicity and Small Steps: pass. One file, one rule, one switch per run, a fixed threshold; no new port, a new diagnostic and a new fact justified in research R8 and FR-015.

Owners: the models file's rule is shared (`packages/contracts`); resolving a round's models is Studio's; the switch and what ran are the Runner's; showing it is Studio's API, the web app and the dashboard.

## Project Structure

### Documentation (this feature)

```text
specs/018-workspace-models/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── contracts/models.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/contracts/
├── src/domain/workspace/models.ts         # new: schema, declaredProviders, parseModels, sessionModels
├── src/domain/runner/step-request.ts      # session.thinking, session.fallback
├── src/domain/runner/step-result.ts       # ran, provider-failed, fallbackReasons
├── src/domain/types/run-events.ts         # run.model-fallback; run.stopping reason
├── src/index.ts
├── schemas/                               # regenerated
└── test/models.test.ts, runner-step.test.ts, run-events.test.ts

apps/runner/
├── src/domain/provider.ts                 # new: fallbackReason, providerSignal, resume text
├── src/domain/finished.ts                 # Snapshot.mainProblem
├── src/domain/observation.ts, outcome.ts  # end: providerFailed → provider-failed
├── src/domain/result.ts, events.ts, facts.ts, container-spec.ts
├── src/app/run-step.ts                    # create with thinking, switch, ran
├── src/ports.ts                           # AgentSession: create thinking, interrupt, switchModel, resume
├── src/adapters/opencode-session.ts
├── src/testing/agent-session.fake.ts, agent-session.contract.ts
├── test/domain/provider.test.ts, test/app/fallback.test.ts, …
├── test/fixtures/workspace/opencode.json  # the `refused` provider
└── test/integration/run-step.e2e.test.ts  # the paid proof

apps/studio/
├── sql/schema.sql                         # versions.ran
├── src/domain/workspace.ts, flow.ts, round.ts, decisions.ts, view.ts, api.ts
├── src/app/context.ts, handle-fact.ts
├── src/ports.ts, adapters/folder-workspace.ts, adapters/postgres-studio-store.ts
├── src/testing/workspace.fake.ts, workspace.contract.ts, fake-database.ts
└── test/…

apps/studio-web/src/…                      # the version's `ran`
apps/dashboard/src/domain/timeline.ts, client  # model that ran, fallback mark
examples/workspace/models.yaml, studio.yaml, opencode.json, README.md
docs/…                                     # see tasks
```

**Ports**: AgentSession (Runner) gains `interrupt`, `switchModel` and `resume`, and `create` takes a thinking; its fake and contract suite change with it, and the contract runs on the pinned image with a refused credential, free. Studio's Workspace gains `models()` and `opencode()`, with the folder adapter, the fake and its contract suite. StudioStore writes and reads `ran` with a version. No new port.

**Structure Decision**: the shared rule follows spec 015's `src/domain/workspace/` in `packages/contracts`; every other change stays in the component that owns it.

## Complexity Tracking

| Addition | Why Needed | Simpler Alternative Rejected Because |
|----------|------------|-------------------------------------|
| Diagnostic `provider-failed` | Ends a session the provider holds instead of waiting for the timeout, and tells people the provider failed (R8) | `session-error` would wait up to the timeout on a long retry and hide the cause |
| Fact `run.model-fallback` | Shows the switch while the run lasts, with the provider's error (FR-015) | `ran` in the result arrives only at the end and holds no error |
