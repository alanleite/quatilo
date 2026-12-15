# Tasks: Studio work and execution views

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md), [UI contract](contracts/ui.md)

**Tests**: Write targeted tests first and demonstrate failures. The existing StudioApi port and its contract suite are unchanged.

## Phase 1: Setup

- [x] T001 Reserve `030-studio-web`, create its worktree and synchronize on current `origin/main`.

## Phase 2: Foundational

- [x] T002 Align the shell and theme with the approved mockups and docs-site identity in `apps/studio-web/src/adapters/page/App.tsx`, `shell.tsx` and `styles/`; keep sign-in and accessible theme selection.
- [x] T003 Keep Home and workspace-derived navigation available without a matching navigation file in `apps/studio-web/src/adapters/page/`, preserving generic artifact operations.

## Phase 3: User Story 1 — Find work needing attention

**Independent test**: Render home with open inputs, approval actions, review wait, ongoing work, partial reads and unrelated flow names.

- [x] T004 [US1] Add tests for home classification, generic flows, read failures and review wait transitions in `apps/studio-web/test/domain/` and `apps/studio-web/test/integration/cycle-page.test.tsx`; exercise the activity-read sequence against the StudioApi fake.
- [x] T005 [US1] Implement pure work classification in `apps/studio-web/src/domain/cycle.ts` and `apps/studio-web/src/domain/artifact-events.ts`.
- [x] T006 [US1] Read the required step and artifact activity responses via a function taking StudioApi in `apps/studio-web/src/adapters/page/start.ts`, and render waiting and ongoing work in `apps/studio-web/src/adapters/page/screens/Home.tsx`, with visible failures and links.

## Phase 4: User Story 2 — Work on a change

**Independent test**: Render steps, versions and inputs; exercise allowed reactions and a stale-version refusal.

- [x] T007 [US2] Add component and reaction-sequence tests for versions, generic step names, unknown fields, inputs, allowed actions and stale refusal in `apps/studio-web/test/integration/`.
- [x] T008 [US2] Adapt artifact and step screens, fields, actions and history to the approved change experience in `apps/studio-web/src/adapters/page/screens/Artifact.tsx` and page styles without bypassing `reaction.ts`.

## Phase 5: User Story 3 — Follow execution and pull requests

**Independent test**: Render several sequential steps, retries, a return, a wait, partial history and a PR merge; verify their state and links.

- [x] T009 [US3] Add tests for distinct per-step attempts, global starts, missing/conflicting starts, late endings, returns, wait transitions, unidentifiable runs or pull requests and safe links in `apps/studio-web/test/domain/artifact-events.test.ts` and `apps/studio-web/test/integration/page.test.tsx`.
- [x] T010 [US3] Correct per-step attempt calculation and timeline descriptions in `apps/studio-web/src/domain/artifact-events.ts`; never infer counts from partial starts or treat cleared review wait as approval.
- [x] T011 [US3] Adapt execution, attempts, returns, review and PR presentation in `apps/studio-web/src/adapters/page/screens/ArtifactEvents.tsx` and its navigation and styles.

## Phase 6: Polish and verification

- [x] T012 Update `apps/studio-web/AGENTS.md`, `docs/status/build.md` and every other document made outdated; review screenshots of changed documentation pages.
- [x] T013 Prove CI-001 by temporarily breaking its version/action guard, run its focused test and record failure, restore the behavior. The refused-save test failed with `required-input` instead of `stale-version` when the refusal was ignored; the guard was restored.
- [x] T014 Prove CI-002 by temporarily making missing activity imply approval or merge, run its focused test and record failure, restore the behavior. The wait-ended test failed when it was described as `Review approved`; the correct description was restored.
- [x] T015 Capture and review the three screens against the approved mockups, kept outside the repository, in light and dark at 1440 and 390 pixels using disposable browsers and synthetic data.
- [x] T016 Run `bun run check` with `RUNNER_TEST_GO_MODEL=openrouter/z-ai/glm-5.3-flash` and `RUNNER_TEST_AI_CREDENTIALS` set to the maintainer's test credentials folder; record output and timings in the PR. Passed in 222.7 seconds: 2,943 tests; 60 paid requests counted and 2 runs uncounted.
- [x] T017 Run `/speckit.converge`, the required model code review, and open a PR without merge; list missing API information and review follow-ups in its description. Done in PR #63.

## Dependencies & Execution Order

Foundation precedes each story. The stories reuse the same screen shell and can be validated separately, though US1 and US3 share activity projections and should not modify those files concurrently. Verification follows all stories; code review follows convergence and the full check.

## Implementation Strategy

Implement Home first, then the change and execution views. Test each slice independently; preserve existing Studio actions and use only existing API data.

## Phase 7: Convergence

- [x] T019 Refresh Home on artifact updates and reconnect using the existing `followUpdates` sequence in `apps/studio-web/src/adapters/page/start.ts` and cover it with the fake in `apps/studio-web/test/integration/start.test.ts`.
- [x] T020 Keep a step in Home when Studio still permits an action after a reaction in `apps/studio-web/src/adapters/page/screens/Home.tsx`, and test it in `apps/studio-web/test/integration/cycle-page.test.tsx`.

## Follow-ups from review

- [ ] T018 [follow-up] needs decision: consider bounded or paged activity reads for Home at `specs/030-studio-web/plan.md`, raised by claude-agent/sonnet (artifact review, round 1); this adds a scaling mechanism beyond the requested experience.
- [ ] T021 [follow-up] needs decision: consider a structured review-wait status rather than matching displayed text at `apps/studio-web/src/domain/cycle.ts`, raised by claude-agent/sonnet (code review, round 1); this adds a representation beyond the requested behavior.
