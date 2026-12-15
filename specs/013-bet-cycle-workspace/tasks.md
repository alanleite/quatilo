---

description: "Tasks for the standard workspace carrying the bet cycle (013)"
---

# Tasks: The standard workspace carries the bet cycle

**Input**: `specs/013-bet-cycle-workspace/spec.md` and `plan.md`

**Tests**: The example workspace test with `bun run test:fast`; Studio's end-to-end test, paid, in the full `bun run check`, the final gate. Screenshots of the changed docs pages run outside the check, in the disposable browsers.

## Phase 1: Flows and skills

- [x] T001 [US1] [US2] [US3] Replace `examples/workspace/flows/idea.yaml` and `change.yaml`, add `bet.yaml`, `learning.yaml` and `fix.yaml` as the plan's table says (FR-001 to FR-009)
- [x] T002 [US4] Remove the skills `shape-idea` and `reshape-idea`; write `frame-bet`, `revise-bet-card`, `plan-evidence`, `revise-evidence`, `consolidate-decision`, `revise-decision`, `read-result`, `plan-fix`, `revise-fix-plan`, and rewrite `write-spec`, `revise-spec`, `write-plan`, `revise-plan`, each with the plan's outline (FR-010, FR-011)

## Phase 2: Tests

- [x] T003 [US2] [US3] [US4] `apps/studio/test/example-workspace.test.ts`: the five flows, the requirements chain, every step's fields, skills and rule against the plan's table, and the skill checks (FR-012)
- [x] T004 [US1] `apps/studio/test/integration/studio.e2e.test.ts`: `idea` then `bet` with `ana` and `bea`, `bet` refused on a new artifact, `register` open after bea's approval alone, the hidden input, the two approvals and the facts of each flow run (FR-013)

## Phase 3: Docs and evidence

- [x] T005 Docs: `examples/workspace/README.md`, `apps/studio/AGENTS.md`, `docs/product/workspace.md`, `docs/status/build.md` with the known limits, and the paid request count in `docs/contributing/how-we-work.md` (FR-014), which needs no change: the full check counted 54, and that page says about 55
- [x] T006 Screenshots of the changed docs pages in the disposable browsers, reviewed (SC-004)
- [x] T007 Full `bun run check` with the development database, recording the paid request count it prints, and, if it counts more than 60, fewer turns in the skills, never a higher ceiling; then the code review round (quatilo-review), then the pull request with the check's summary

## Phase 4: Convergence

- [x] T009 Align the plan's skill outline with the skills, whose revision guidance sits within Source, Fields and Questions, per plan: Skills (partial)

- [x] T010 The full check on e960cfd counted 61 paid requests: two refused results of the end-to-end test, a `placeholder` dropped from the props of `bet.evidence`'s `observed` and invalid JSON in `bet.decision`. The inputs of steps with skills hold only a label, every skill asks for valid JSON, and the test prints each refused result, per T007 (partial)

## Follow-ups from review

- [ ] T008 [follow-up] needs decision: keep a person's verdict across a revision of `bet.evidence`, which today opens every input empty again, at specs/013-bet-cycle-workspace/spec.md (edge cases), raised by claude-agent/sonnet (artifact review, round 2); a Studio behavior, out of this spec's scope
