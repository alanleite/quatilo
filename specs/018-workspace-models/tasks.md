# Tasks: The workspace's default and fallback model

**Input**: `specs/018-workspace-models/` (spec, plan, research, data model, contracts)

Tests come with each task; a task is done when its fast tests pass and `bun run check:fast` is green.

## Phase 1: Shared contracts

- [x] T001 `packages/contracts/src/domain/workspace/models.ts`: the models file's schema, `declaredProviders`, `parseModels`, `sessionModels`, `thinkingPattern`, exported from `src/index.ts`; `test/models.test.ts` covers each row of the resolution table, unknown keys, a bad model, a bad thinking, an undeclared provider for the default, the fallback and a step's model, and an `opencode.json` without `provider` (FR-001 to FR-004, FR-019)
- [x] T002 `step-request.ts`: `session.thinking` and `session.fallback` optional; `step-result.ts`: `fallbackReasons`, `ran` (optional in the schema, nullable), the diagnostic `provider-failed` (failed); `run-events.ts`: `run.model-fallback` and `provider-failed` as a `run.stopping` reason; regenerate `schemas/` (FR-008, FR-013 to FR-015)

## Phase 2: The Runner (US2, US3, US4)

- [x] T003 `src/domain/provider.ts`: `fallbackReason`, `providerSignal`, the resume text; `test/domain/provider.test.ts` with every type of research R1 and the 30-second threshold (FR-010, CI-001)
- [x] T004 `src/domain/finished.ts` `mainProblem`; `observation.ts` and `outcome.ts` `providerFailed` → `provider-failed`; `result.ts` `ran`; `events.ts` and `facts.ts` `run.model-fallback`; `container-spec.ts` context limit on both models; their tests (FR-009, FR-013, FR-014)
- [x] T005 `src/ports.ts` AgentSession: `create` with thinking, `interrupt`, `switchModel`, `resume`; the fake and the contract suite (FR-009, FR-011)
- [x] T006 `src/app/run-step.ts`: create with thinking; on a signal, switch once (interrupt when waiting, switch, resume with the arrival rule) or stop with `provider-failed`; `ran` in the result; `test/app/fallback.test.ts`: each signal falls back and succeeds in one attempt, each non-signal ends `session-error`, a second signal, no fallback, an equal fallback and a refused switch end `provider-failed`, a waiting call of 30 seconds or more is interrupted, then switched, then resumed, in that order, and one under 30 seconds is not, a first poll after the resume that still shows the primary's failure or the interrupt keeps waiting, a resume of unknown arrival is read and never sent twice, a cancel or the timeout during the switch sends nothing and keeps its outcome, a refused interrupt and a resume proven not to arrive end `provider-failed`, a key-like run in the provider's message is masked, and the result and facts (FR-010 to FR-015, CI-001 to CI-004)
- [x] T007 `src/adapters/opencode-session.ts`: the variant on create, the main session's last messages in the snapshot, `interrupt`, `switchModel`, `resume`; the integration contract on the pinned image, with no paid call: a refused credential reads as `provider.auth`, the switch is accepted, and after a resume to another refused model the primary's failure before the resume message is ignored while the new one counts (SC-007)
- [x] T008 The paid proof: the `refused` provider in `test/fixtures/workspace/opencode.json`; `run-step.e2e.test.ts` runs `refused/openai/gpt-4.1-nano` with the fallback `openrouter/openai/gpt-4.1-nano` and asserts `succeeded`, `ran`, the `run.model-fallback` event and the evidence's models; the paid ledger's count (SC-006)

## Phase 3: Studio (US1, US4)

- [x] T009 `src/domain/workspace.ts`: `studio.yaml` without `model`; `flow.ts`: `session.thinking`; Workspace port `models()` and `opencode()` with the folder adapter, the fake and the contract suite (FR-005 to FR-007)
- [x] T010 `src/app/context.ts`, `decisions.ts`, `round.ts`: the round's models from `sessionModels`; a missing or invalid models file, or an undeclared step provider, fails the round with its problems and enqueues nothing; tests for each row of the table and each refusal (FR-004, FR-005, SC-005)
- [x] T011 `sql/schema.sql` `versions.ran`; `handle-fact.ts`, the decision that records a version and the store keep the result's `ran`; the step's API answer gives `ran` on `current` and `history`; tests, the store contract on PostgreSQL included (FR-016)
- [x] T012 `apps/studio-web`: the version shows the model and thinking that ran and, on a fallback, that it was the fallback and why; a rendering test from a recorded answer (FR-017, SC-008)

## Phase 4: The dashboard

- [x] T013 `apps/dashboard`: a run's model from `ran` when its result has it, and a fallback mark with its reason on the bar and in its details, from the result or from the run's `run.model-fallback` fact; domain tests (FR-018)

## Phase 5: The example workspace and the docs

- [x] T014 `examples/workspace`: `models.yaml`, `studio.yaml` without its model, `opencode-go` in `opencode.json`, its README; `test/example-workspace.test.ts` reads the models file; Studio's test workspaces get a models file; the Studio end-to-end test's credentials hold `opencode-go` too, since the example declares it, and `apps/studio/AGENTS.md` says so
- [x] T015 Docs: Workspace (the models file, a step's model and thinking, the example), Concepts (default and fallback model), Runner (request, result, outcomes, a section on the provider failing, ports, facts), Studio (a round's models, the API's `ran`), Orchestrator (an execution's session step and the models file), Communication if it lists the Runner's facts, Decisions (AI providers), Build status, Releases; spec 007's contracts `workspace.md`, `round.md` and `api.md`; `apps/runner/AGENTS.md`, `apps/studio/AGENTS.md` and `apps/dashboard/AGENTS.md`; How we work if it describes the paid ledger's count
- [x] T016 Critical invariant proofs CI-001 to CI-004: break each behavior, run its test, record the failure, restore
- [x] T017 Full `bun run check`, screenshots of every changed docs page and of the web app's version with a fallback, in the browser pool. Done in PR #47.

## Phase 6: Convergence

- [x] T019 [convergence] A direct contract test that `session.run` carries the session's thinking and fallback and refuses a fallback that is not `provider/model` (FR-008), in `packages/contracts/test/write.test.ts`; Studio's round tests covered it only through the enqueue

## Notes

Critical invariant proofs (T016), run on 2026-12-08: each behavior was broken in the working tree, its tests run, and the file restored with `git checkout`.

- CI-001: `provider.invalid-output` mapped to a fallback reason in `src/domain/provider.ts`: `provider.test.ts` fails two tests and `fallback.test.ts` fails `provider.invalid-output ends session-error with no switch`.
- CI-002: the check that a run already switched removed from `run-step.ts`: `fallback.test.ts` fails `the fallback fails too: provider-failed, one switch, ran names the fallback`.
- CI-003: a resume of unknown arrival treated as not arrived, so sent again: `fallback.test.ts` fails `a resume whose arrival is unknown is read, not sent again` and `a resume that cannot be proven either way makes the run lost`.
- CI-004: `ran` built from the primary at the switch: `fallback.test.ts` fails the five signal tests and the waiting test.

Evidence from real infrastructure, 2026-12-08:

- The AgentSession contract's spec 018 tests on the pinned image, no paid call: 3 pass, 0 paid requests counted.
- The paid fallback run of `run-step.e2e.test.ts`: `succeeded`, `ran` on `openrouter/anthropic/claude-haiku-5.5` with `credential-refused`, 3 requests counted (one refused, free, and two on the fallback); usage `null`, since the refused call reports no tokens.
- Studio's integration tests (workspace and store contracts, concurrency, accounts, rounds), the studio-web API contract and the dashboard contract on the development database.
- Screenshots in the disposable browsers, reviewed, under the browser pool's artifacts folder `q018`: the step and an earlier version written by the fallback, and every changed docs page.

## Code review

### Round 1, 2026-12-08: code review of the branch against `ff8b3be`

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da8224abdffeqd2JI2lPcgorMy | 2026-12-08T22:54:26Z | 2026-12-08T22:54:39Z | 2026-12-08T22:56:13Z | 2 |
| 2 | claude-agent/sonnet | ses_da822259fffeFxf8DGqG1GwpvS | 2026-12-08T22:54:26Z | 2026-12-08T22:54:48Z | 2026-12-08T22:57:50Z | 4 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| C1 | in scope | high | After a resume, the session record could still say the first model failed while the fallback had already ended well, so a run that succeeded on the fallback ended `session-error` | `apps/runner/src/adapters/opencode-session.ts` | sol | fix: after a resume, whether the main session failed comes only from its own `idle` message after the resume message (`mainFailedSince` in `src/domain/recent.ts`), with fast tests |
| C2 | in scope | medium | A resume message not yet listed made the whole window count, so the first model's failure could end the run `provider-failed` | `apps/runner/src/adapters/opencode-session.ts` | sonnet | fix: a short window without it counts nothing; only a full window that rolled past it is all newer (`after` in `src/domain/recent.ts`), with fast tests |
| C3 | in scope | medium | A refused interrupt or switch answered after the deadline ended `provider-failed` instead of `timeout` | `apps/runner/src/app/run-step.ts` | sol | fix: the cancel and the timeout are checked after each call, before its answer is read; a test for each call, proven to fail without the fix |
| C4 | in scope | low | A status outside 100 to 599 would fail the switch fact's validation | `apps/runner/src/adapters/opencode-session.ts` | sonnet | fix: recorded as `null` |
| C5 | in scope | low | The mask missed keys split by `.`, `/`, `+` or `=` | `apps/runner/src/domain/provider.ts` | sonnet | fix: those characters join the masked class, with a test |
| C6 | in scope | low | The spec's status still said Draft | `specs/018-workspace-models/spec.md` | sonnet | fix |
| C7 | out of scope | | A fixed window of 10 messages rather than a cursor | adapter | sonnet | needs decision: T020 |
| C8 | out of scope | | Studio reads `models.yaml` and `opencode.json` for every decision, not only a round's start | `apps/studio/src/app/context.ts` | sonnet | needs decision: T021 |

Verdict: fix and run round 2.

### Round 2, 2026-12-08: code review of the branch against `ff8b3be`

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da81e76b8ffeqWr6MSO6VNg34u | 2026-12-08T22:58:36Z | 2026-12-08T22:58:50Z | 2026-12-08T22:59:57Z | 2 |
| 2 | claude-agent/sonnet | ses_da81e51aaffevVnQ30MAsGohma | 2026-12-08T22:58:36Z | 2026-12-08T22:59:00Z | 2026-12-08T22:59:53Z | 2 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| D1 | in scope | medium | A switch that succeeded while a cancel or the timeout arrived was neither recorded nor named in `ran` | `apps/runner/src/app/run-step.ts` | sol | fix: a switch that succeeded is recorded first, then the cancel or timeout stops the run before the resume; the two tests assert the fact and `ran`, proven to fail without the fix |
| D2 | in scope | medium | A resend of the resume refused after the deadline ended `provider-failed` instead of `timeout` | `apps/runner/src/app/run-step.ts` | sol | fix: the cancel and timeout are checked after each resume call; a test, proven to fail without the fix |
| D3 | in scope | low | T017 unchecked while the spec says implemented | tasks.md | sonnet | fix: T017 is checked once the full check passes, with its summary in Notes |
| D4 | in scope | low | The numbering skips T018 among tasks | tasks.md | sonnet | rejected: T018 is the first follow-up, numbered by the next free id as the review rule says |
| D5 | out of scope | | The model's part after `/` accepts any text, as the request's pattern already did | contracts | sonnet | rejected: no regression |
| D6 | out of scope | | A flow step's model pattern is looser than the models file's | apps/studio/src/domain/flow.ts | sonnet | rejected: a step's undeclared provider is refused when its round starts, as FR-005 says |

Verdict: continue. No in-scope blocker or high finding; both mediums fixed.

### Round 3, 2026-12-09: code review after specs 012, 016 and 017, base `b3e8bc0`

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da7ce7077ffeKXPiZfFN5pw5ft | 2026-12-09T00:25:45Z | 2026-12-09T00:26:14Z | 2026-12-09T00:27:25Z | 2 |
| 2 | openai/gpt-6.1-terra | ses_da7ce706bffeMMEuHtZUUDXgYJ | 2026-12-09T00:25:45Z | 2026-12-09T00:26:14Z | 2026-12-09T00:26:36Z | 2 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| E1 | in scope | high | A full window missing a pending resume could count the primary's old error as a fallback failure | `apps/runner/src/adapters/opencode-session.ts` | sol, terra | fix: use the existing paginated message reader to establish the resume boundary, with an adapter regression for a pending resume and one beyond a page |
| E2 | in scope | medium | A successful session creation meeting a cancel or timeout could omit `ran` | `apps/runner/src/app/run-step.ts` | terra | fix: record `ran` on successful creation before the interruption check, with cancel and timeout tests |
| E3 | in scope | medium | A provider signal returned after the deadline could override the timeout | `apps/runner/src/app/run-step.ts` | sol | fix: check interruption before the signal, with tests on the primary and fallback |

Verdict: fix and run a further round after the full check. The earlier full check at `fb440f5` is historical after these fixes.

### Round 4, 2026-12-09: code review of the branch against `b3e8bc0`

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da7c53e92ffe9otuLUY8kfEQ8E | 2026-12-09T00:35:50Z | 2026-12-09T00:36:17Z | 2026-12-09T00:37:34Z | 1 |
| 2 | openai/gpt-6.1-terra | ses_da7c53e8fffeJ4klebKin0LEzh | 2026-12-09T00:35:50Z | 2026-12-09T00:36:17Z | 2026-12-09T00:36:54Z | 2 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| F1 | in scope | medium | A resume arrival lookup that passed both timeout and grace could end `prompt-unconfirmed` instead of `timeout` | `apps/runner/src/app/run-step.ts` | sol | fix: check interruption immediately after the arrival read; a regression failed before the fix and passes after it |
| F2 | in scope | low | Studio's agent instructions omit the OpenCode Go credential required by its end-to-end test | `apps/studio/AGENTS.md` | terra | fix: name both credential files |
| F3 | in scope | low | Research names a different fallback model from the one the paid proof runs | `specs/018-workspace-models/research.md` | terra | fix: name the model used by the test and the recorded proof |

Verdict: pass; all accepted findings fixed. No further review round.

## Integration with spec 016

- [x] T022 Read and validate workspace models and providers for every Orchestrator session dispatch; use the shared resolution rule, preserve execution snapshots and stop invalid setup without enqueueing. Cover default, overrides, fallback, rereads, persistence and the 016 integration.
- [x] T023 Prove the Runner resets its finished-snapshot settling window on fallback after the 012 rebase.

## Follow-ups from review

- [ ] T018 [follow-up] needs decision: a context limit of its own for the fallback model, which may have another context window, at specs/018-workspace-models/spec.md FR-009, raised by claude-agent/sonnet (artifact review, round 2); a new setting the spec does not have
- [ ] T020 [follow-up] needs decision: read the main session's messages since the resume message with OpenCode's cursor instead of a fixed window of 10, at apps/runner/src/domain/recent.ts, raised by claude-agent/sonnet (code review, round 1); a design change, not a defect
- [ ] T021 [follow-up] needs decision: read `models.yaml` and `opencode.json` only when a round starts, not for every decision, at apps/studio/src/app/context.ts, raised by claude-agent/sonnet (code review, round 1); an optimization the spec does not ask for
