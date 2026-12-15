---

description: "Tasks for the Studio web app (008)"
---

# Tasks: The Studio web app

**Input**: Design documents from `specs/008-studio-web/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/web.md, contracts/api-change.md, contracts/cli.md, quickstart.md

**Tests**: Tests cover real behavior and failure paths. Fast tests run with `bun run test:fast`; tests that need PostgreSQL or a process live under `test/integration/`. `bun run check` is the final gate. Browser evidence runs outside the check, in the disposable browsers.

**Organization**: setup, then Studio's small API change, then the app's domain (pure, tested with values), its port with fake and contract suite, its adapters and server, the page, the CLI, docs, and the evidence.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US7)

## Path Conventions

- Code follows `docs/architecture/code.md` in `apps/studio-web` (new), `apps/studio` and `apps/cli`
- Integration tests run one at a time against the shared development PostgreSQL

---

## Phase 1: Setup

- [x] T001 Create `apps/studio-web` (`package.json` `@quatilo/studio-web` with `react`, `react-dom` 19.3.1, `@types/react`, `@types/react-dom` 19.3.0, `@types/bun`; `tsconfig.json` with `jsx: react-jsx` and the DOM library; `AGENTS.md`); run `bun install` (plan Technical Context)
- [x] T002 [P] `biome.json` lints and formats `.tsx` files, so the class ban and the pure-layer rules reach `.tsx`; the architecture check reads `.tsx` with a TSX transpiler (its imports were read as TypeScript and failed), with a planted case in `scripts/check-architecture.test.ts`; `bun test` already runs `.test.tsx`. CSS stays outside Biome: adding it reformatted the site's stylesheet, beyond this spec

## Phase 2: Studio's API change

- [x] T003 [US2] `step.fields` and `step.skills` in `apps/studio/src/domain/view.ts`; test in `apps/studio/test/domain/api.test.ts` or the step tests; update `specs/007-studio/contracts/api.md` (FR-024, contracts/api-change.md)

## Phase 3: The app's domain

- [x] T004 [P] [US2] `src/domain/api.ts`: the API's bodies as the page reads them, `ApiRefusal`, `apiRefusal`, `isApiRefusal`, `unreachable`
- [x] T005 [P] `src/domain/route.ts` with `test/domain/route.test.ts`: parse and format every route of contracts/web.md; unknown hashes
- [x] T006 [P] [US2] `src/domain/fields.ts` with `test/domain/fields.test.ts`: label, known component, added, shown value, own input only (CI-001), drafts tied to their version, decimal number parsing (`12`, `-3`, `2.5` accepted; `1e3`, `0x10`, `Infinity`, blank handled), required inputs empty
- [x] T007 [US3] [US4] `src/domain/step-page.ts` with `test/domain/step-page.test.ts`: header, banner for each state, sections, files, buttons and notes (enabled by a typed first value; request revision from `step.skills`), rule progress, history, and `reactionPlan`, which leaves out drafts of another version (CI-002)
- [x] T008 [P] [US6] `src/domain/artifacts.ts` with `test/domain/artifacts.test.ts`: rows newest first, names (with and without a flow run), the flow run going, start options and refused flows
- [x] T009 [P] [US3] `src/domain/refusal.ts` with `test/domain/refusal.test.ts`: a sentence for every code of the API contract, `unreachable`, an unknown code
- [x] T010 [P] [US5] `src/domain/live.ts` with `test/domain/live.test.ts`: phases, 45 s silence (CI-004), retry waits, labels
- [x] T011 [P] [US7] `src/domain/command.ts` with `test/domain/command.test.ts`: `serve --studio --host --port`, refusals

## Phase 4: The port

- [x] T012 [US1] `src/ports.ts` `StudioApi`; `src/testing/studio-api.contract.ts` (research R5); `src/testing/studio-api.fake.ts`; `test/studio-api.contract.test.ts`; `src/testing/fixtures.ts`, recorded step, artifact and flow responses for the domain and page tests
- [x] T013 [US1] `src/adapters/http-studio-api.ts` (fetch, SSE parsing, `unreachable`); `test/integration/studio.ts` (fixture workspace, the development database recreated as Studio's integration tests do, Studio as a process, accounts with usernames of the fixture team) and `test/integration/studio-api.contract.test.ts`

## Phase 5: The server

- [x] T014 [US7] `src/adapters/proxy.ts`, `src/adapters/bundle.ts`, `src/main.ts serve` with `/`, `/app.js`, `/app.css`, `/standalone`, `/api/*`; `test/integration/server.test.ts` against a stand-in Studio: the page, a passed call with its token, a streamed answer that stays silent longer than 10 seconds and stays open, a client that goes away closing the call to Studio, Studio unreachable (FR-022)
- [x] T015 [P] [US7] `test/manifest.test.ts`: no database library and no Quatilo package (SC-006)

## Phase 6: The page

- [x] T016 Copy the kit and the styles into `src/adapters/page/kit/` and `src/adapters/page/styles/`, English strings, trimmed (research R4)
- [x] T017 [US1] `src/adapters/page/main.tsx`, `relay.ts` with `test/integration/relay.test.ts`, `session.ts` with `test/integration/session.test.ts` (a kept sign-in, a wrong password, an unreachable Studio, sign-out clearing the storage, a later `unauthenticated` returning to sign-in), `page.html`, `App.tsx`: routes, shell, sign in and out (FR-001, FR-002)
- [x] T018 [US6] `screens/Artifacts.tsx`, `screens/Artifact.tsx`: list, one artifact, starting a flow (FR-003, FR-004)
- [x] T019 [US2] [US3] [US4] `fields.tsx` (component map with the fallback), `reaction.ts` (`performReaction`) with `test/integration/reaction.test.ts` on the fake (a held save, a refused save; CI-002, SC-004), and `screens/Step.tsx`, `screens/Version.tsx`: fields, drafts saved on leaving a field, comments, reactions with the plan, rule, history, writing, failed and retry, finished, waiting, refusals (FR-005 to FR-016)
- [x] T020 [US5] `follow.ts` (`followUpdates`): reads again on each `open` and `changed`, feeds the live state, reconnects when it asks; `test/integration/follow.test.ts` on the fake with a fake clock (CI-004, SC-005); the indicator in the page (FR-017, FR-018)
- [x] T021 [US2] [US3] `test/integration/page.test.tsx`: screens rendered from `src/testing/fixtures.ts`: an unknown component (CI-003), an added field, own inputs only, gated buttons with notes, no revision skill, rule progress, writing, failed, finished, waiting, a history version with its files, the current version's files

## Phase 7: The CLI

- [x] T022 [US1] `apps/cli`: `--web-port`, `--web-host` in `src/domain/command.ts`; `Processes.portFree` takes the address to check; the web app as the third process in `src/app/up.ts`; tests in `test/command.test.ts`, `test/up.test.ts`; update `specs/007-studio/contracts/cli.md` and `apps/cli/AGENTS.md` (FR-023, contracts/cli.md)

## Phase 8: Docs

- [x] T023 `docs/status/build.md` (the web app built, the CLI starts it, differences and gaps), `docs/architecture/studio.md` ("Read a step" names the declared fields), `docs/contributing/how-we-work.md` (running the app by hand, the standalone page), `AGENTS.md`, `apps/studio/AGENTS.md`; screenshots of the changed site pages

## Phase 9: Evidence

- [x] T024 [US1] Walk the `idea` flow through the standalone page in the disposable browsers, relayed to a real `quatilo up` by a driver outside the repository, from sign-in to the finished flow run with a revision; capture each screen at 1440 and 390 px, the failed round and the silent stream from changed recorded answers, labeled as such (SC-002). This is evidence for the pull request, not a check
- [x] T025 Full `bun run check` with the development database up (SC-001) Done in PR #36.

## Dependencies

- T003 before T013 (the contract suite reads `step.fields`); T004 before T005 to T012; T012 before T013 and the page; T016 before T017 to T021; T014 before T024; T022 before T024.

## Notes

- No task builds `quatilo template`; the app is copyable by keeping everything it needs inside `apps/studio-web`.

## Follow-ups from review

- [ ] T026 [follow-up] needs decision: a content-security-policy header on the page, and keeping the token in `sessionStorage` instead of `localStorage`, at contracts/web.md:19, raised by claude-agent/sonnet (artifact review, round 1); hardening beyond the spec
- [ ] T027 [follow-up] needs decision: pass only the API contract's path prefixes to Studio instead of any path under `/api/`, at contracts/web.md:26, raised by claude-agent/sonnet (artifact review, round 1); hardening beyond the spec, and Studio answers `not-found` for any other path
- [x] T028 [follow-up] needs decision: sign out every tab of the browser when one signs out, at spec.md:145, raised by claude-agent/sonnet (artifact review, round 1); a new capability. Resolved by spec 044: signing out revokes the shared token, and the other tabs return to sign-in.
- [ ] T029 [follow-up] needs decision: Studio could give a round's attempt limit in the step response instead of the app knowing it is three, at data-model.md:30, raised by claude-agent/sonnet (artifact review, round 2); an API change beyond FR-024
- [ ] T030 [follow-up] needs decision: a time and size limit on the bodies the web app's server passes to Studio, at apps/studio-web/src/adapters/proxy.ts:11, raised by claude-agent/sonnet (code review, round 1); hardening beyond the spec
- [ ] T031 [follow-up] needs decision: the web port is checked by binding it before the web app starts, so another process can take it in between, at apps/cli/src/app/up.ts:86, raised by claude-agent/sonnet (code review, round 1); the same holds for Studio's and the database's ports since spec 007, and closing it needs a change to how `up` starts its processes
- [ ] T032 [follow-up] needs decision: security headers and a Host or Origin check on the web app's server when it listens on a LAN address, at apps/studio-web/src/main.ts:34, raised by claude-agent/sonnet (code review, round 2); hardening beyond the spec
