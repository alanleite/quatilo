---

description: "Tasks for the Studio, first delivery (007)"
---

# Tasks: The Studio, first delivery

**Input**: Design documents from `specs/007-studio/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/api.md, contracts/cli.md, contracts/round.md, contracts/workspace.md, quickstart.md

**Tests**: Tests cover real behavior and failure paths. Fast tests run with `bun run test:fast`; tests that need PostgreSQL, Docker, the image or the test credentials live under `test/integration/`. `bun run check` is the final gate.

**Organization**: Phase 2 changes the shared code every later phase builds on. Studio's domain (Phase 3) is pure and tested with values; its ports and use cases (Phase 4) run on fakes; adapters and the process (Phase 5) run on PostgreSQL; the CLI and the example workspace (Phase 6) make the end-to-end test (Phase 7) possible.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US8)

## Path Conventions

- Code follows `docs/architecture/code.md` in `apps/studio`, `apps/cli` (new), `packages/content-store` (new), `packages/contracts`, `packages/fact-log`, `packages/work-queue` and `apps/runner`
- Integration tests run one at a time against the shared development PostgreSQL; each file recreates the `quatilo` schema

---

## Phase 1: Setup

- [x] T001 Create `apps/studio/package.json` dependencies (`@quatilo/contracts`, `@quatilo/fact-log`, `@quatilo/work-queue`, `@quatilo/content-store`, `postgres` 4.2.0, `zod` 4.6.7, `js-yaml` 5.5.0) and `apps/cli` (`package.json` `@quatilo/cli`, `tsconfig.json`, `AGENTS.md`); add the root script `quatilo`; run `bun install` (plan Technical Context)
- [x] T002 [P] Create `packages/content-store` (`package.json`, `tsconfig.json`, `AGENTS.md`) and move `apps/runner/sql/schema.sql` to `packages/content-store/sql/schema.sql`; update `schemaFiles` in `scripts/db-recreate.ts`: fact log, work queue, content store, Studio (research R8)

## Phase 2: Shared code

- [x] T003 [US7] Roles, owner and checksum in `scripts/db-recreate.ts`: create `quatilo_owner`, `quatilo_studio`, `quatilo_components` when missing, set passwords from the environment, create the schema owned by `quatilo_owner`, apply the files under its role, store the checksum as the schema's comment, and `--if-changed`; tests in `scripts/integration/db-recreate.test.ts` (research R7, contracts/cli.md)
- [x] T004 [US7] After T005 and T006, which edit the same files: grants and row-level security in `packages/fact-log/sql/schema.sql` (policies, `version_approved_by_person`), `packages/work-queue/sql/schema.sql` and `packages/content-store/sql/schema.sql` (data-model.md)
- [x] T005 [P] [US1] Contracts: replace `plan.approved` with `version.approved`; add `flow-run.started`, `version.recorded`, `version.revision-requested`, `round.failed`, `step.finished`, `flow-run.finished` in `packages/contracts/src/domain/types/studio-facts.ts`; rename `artifacts` to `versions` in `session-run.ts` and `step-request.ts`; update tests and fixtures in `packages/contracts`, `packages/fact-log` and `packages/work-queue`; run `bun run contracts:export` (research R5)
- [x] T006 [P] [US4] Work queue: `attempt_limit` on `work_items`; `enqueueWork(…, { attemptLimit })`; claim and finish decide with `min(item, taker)`; fake, adapter and contract suite; tests in `packages/work-queue/test/domain/lease.test.ts` and `test/app/queue.test.ts` (research R9)
- [x] T007 [P] Content store package: port, PostgreSQL adapter moved from `apps/runner` with `missing`, fake, contract suite, both contract tests (research R8)
- [x] T008 Runner: `versions` and `/run/versions/` in `apps/runner/src/domain/layout.ts`, `container-spec.ts`, `app/run-step.ts`, testing and tests; compose the content store from `@quatilo/content-store`; move the paid request ledger to `scripts/paid-requests.ts` (FR-033, FR-034, research R12)

## Phase 3: Studio's domain

- [x] T009 [P] [US5] `apps/studio/src/domain/catalog.ts`: catalog schema, prop types, value check, emptiness; `test/domain/catalog.test.ts`
- [x] T010 [P] [US5] `domain/flow.ts`: flow schema and checks against a catalog, problems per file, duplicate ids, a required read-only field in a step without a start skill; `test/domain/flow.test.ts`
- [x] T011 [P] [US2] `domain/workspace.ts`: teams and `studio.yaml` schemas; `test/domain/workspace.test.ts`
- [x] T012 [P] [US5] `domain/fields.ts`: the checks of a round's `fields.json` (data-model.md, Validation); `test/domain/fields.test.ts`, one case per problem and an added field (SC-003)
- [x] T013 [P] [US2] `domain/rule.ts`: counting and the outcome; `test/domain/rule.test.ts`, every scenario of User Story 2 (SC-002, CI-003)
- [x] T014 [US2] `domain/run.ts` and `domain/decisions.ts`: the aggregate, changes and effects; start a flow run, save an input, comment, react, ask again, record a round's end, with every refusal; `domain/facts.ts` building Studio's events; `test/domain/decisions.test.ts`
- [x] T015 [US4] `domain/round.ts`: the work item, versions named `r<ordinal>-<step>-<n>`, the input and the instructions; `test/domain/round.test.ts` (contracts/round.md)
- [x] T016 [US3] `domain/view.ts`: the step's read model, own inputs only, snapshots, history, content, actions; `test/domain/view.test.ts` (CI-005)
- [x] T017 [US8] `domain/api.ts`: routes, bodies, error answers; `domain/command.ts`: Studio's arguments; tests

## Phase 4: Ports and use cases

- [x] T018 [US1] `apps/studio/src/ports.ts`: StudioStore, WorkRequests, Facts, ContentStore, Workspace, Authentication, Roles, Clock, Ids
- [x] T019 [US1] Fakes in `src/testing/`: `fake-database.ts` shared by StudioStore, WorkRequests and Facts (research R13), and the other six fakes
- [x] T020 [US1] Contract suites in `src/testing/*.contract.ts` and the fast contract tests in `test/*.contract.test.ts`
- [x] T021 [US1] Use cases in `src/app/`: sign in, catalog, flows, start a flow run, artifacts, read a step, read a version and a file, save an input, comment, react, ask again, revision, add an account, handle a fact, handle a request
- [x] T022 [US2] [US3] `test/app/steps.test.ts` (reactions and the rule, own inputs and snapshots, comments, finished steps), including the refusal order of FR-009; a flow changed after its run started leaves the run on its copy, for reading and for the next round (SC-006, SC-007, CI-002, CI-005, FR-004)
- [x] T023 [US4] `test/app/rounds.test.ts` and `test/domain/decisions.test.ts`, including a missing hash whose problem names the path and no `sha256:` (CI-004, CI-006)
- [x] T024 [US8] `test/app/steps.test.ts` and `test/domain/api.test.ts`: authentication, every route, error codes, no `sha256:` in any answer (SC-008)
- [x] T025 [US1] `test/app/idea-flow.test.ts`: the `idea` flow on the fakes with a fake Runner result, end to end

## Phase 5: Adapters and the Studio process

- [x] T026 [US1] `apps/studio/sql/schema.sql` with grants; adapters `postgres-studio-store.ts`, `queue-work-requests.ts`, `log-facts.ts`, `postgres-content.ts`, `folder-workspace.ts`, `local-accounts.ts`, `teams-roles.ts`, `system-clock.ts`, `uuid-ids.ts`
- [x] T027 [US1] Integration contract tests in `apps/studio/test/integration/`, run as `quatilo_studio`; `concurrency.test.ts`: two parallel flow run starts on one artifact give one flow run, two parallel reactions on one step are both counted
- [x] T028 [US7] `test/integration/database-users.test.ts` (SC-005, CI-001); as `quatilo_components`, claim and finish a work item, insert a fact that is not an approval, insert content and move a reader position
- [x] T029 [US1] `src/main.ts`: `serve` (HTTP server, updates stream, fact reader) and `user-add`
- [x] T030 [US4] `test/integration/rounds.test.ts`: Studio's process with the test playing the Runner on the real queue: a failed attempt then a valid result; three invalid results; a mix of a failed attempt, an invalid result and a lease that ran out; a given-up item; ask again (SC-004); the updates stream sends `changed` within two seconds of a write (User Story 8)

## Phase 6: CLI and example workspace

- [x] T031 [US6] `apps/cli`: domain (arguments, state, the Runner's configuration, container names), ports Docker, Processes, StateFiles, Randomness, adapters, fakes, contract suites, use cases `up` and `user-add`, `main.ts`; tests, including exit 2 when the container exists or a port is taken
- [x] T032 [P] [US1] `examples/workspace/`: `catalog.yaml`, `teams/team.yaml`, `studio.yaml`, `flows/idea.yaml`, `flows/change.yaml`, `opencode.json`, `.opencode/.gitignore` and six skills; `apps/studio/test/example-workspace.test.ts` loads and validates it

## Phase 7: End to end

- [x] T033 [US1] `apps/studio/test/integration/studio.e2e.test.ts`: `quatilo up`, `quatilo user add`, the `idea` flow through the API and the real Runner, facts in order, paid requests counted; the database sessions of the flow's processes use only `quatilo_studio` and `quatilo_components`; SIGINT ends `up` with 0, the container gone and its volume kept (SC-001, FR-038, User Story 6)

## Phase 8: Docs and polish

- [x] T034 Update `docs/status/build.md` and `docs/status/releases.md`; `docs/architecture/studio.md` catalog example; `docs/architecture/decisions.md` Repository; `docs/contributing/how-we-work.md` (paid requests, development database users); `AGENTS.md` of every touched module; `README.md` if it names how to run
- [x] T035 Screenshots of every changed site page through the disposable browser pool
- [x] T080 Critical invariant proofs: for CI-001 to CI-006, break the behavior, run the test, record the failure in Notes, restore

## Dependencies

Phase 2 before everything; Phase 3 tasks are independent of each other except T014 to T017, which use T009 to T013; Phase 4 needs Phase 3; Phase 5 needs Phase 4; T031 and T032 need T029; T033 needs all.

## Notes

Critical invariant proofs (T080), run on 2026-12-08: each behavior was broken in the working tree, its test run, and the file restored with `git checkout`.

- CI-001: the components' insert policy with `check (true)`: `database-users.test.ts` fails "the components' user cannot insert version.approved"; the check constraint as `check (true)`: it fails "Studio's user cannot insert version.approved with an actor that is not a person".
- CI-002: the `step-finished` refusal removed from `writable`: `steps.test.ts` fails "on a finished step every write is refused and nothing changes".
- CI-003: the rule counting every last reaction, roles or not: `rule.test.ts` fails "a reaction without a required role is not counted and does not hold the step"; the stale-version check disabled: `steps.test.ts` fails "a stale version is refused".
- CI-004: the current-round check disabled: `decisions.test.ts` fails "a valid result of a round that is no longer the step's current one records no version"; with the handled-item check removed too: `rounds.test.ts` fails "the same fact read twice records one version".
- CI-005: the person filter removed from the step's own inputs: `steps.test.ts` fails "each person reads only their own input while the version is open".
- CI-006: the retry enqueued with the full limit of three: `rounds.test.ts` fails three self-healing tests.

## Follow-ups from review

- [x] T081 [follow-up] needs decision: the updates stream needs the `Authorization` header, which a browser `EventSource` cannot send; the web app reads it with `fetch` or the API accepts another credential at contracts/api.md:98, raised by claude-agent/sonnet (artifact review, round 1); a design question for the web app's spec. Resolved by spec 008: the web app reads the stream with `fetch` and sends the bearer token.
- [ ] T082 [follow-up] needs decision: grant only `insert` on append-only tables (`comments`, `versions`, `version_fields`, `version_files`, `reactions`) so the database enforces "never updated" at data-model.md:5, raised by claude-agent/sonnet (artifact review, round 1); hardening beyond the spec
- [ ] T083 [follow-up] needs decision: restrict Studio's other fact types (`step.finished`, `version.recorded`, `flow-run.finished`…) to Studio's database user, as approvals are, at data-model.md:29, raised by claude-agent/sonnet (artifact review, round 1); the page restricts only approvals
- [ ] T084 [follow-up] needs decision: serve a version's HTML files with `Content-Disposition: attachment` or `X-Content-Type-Options: nosniff` at contracts/api.md:80, raised by claude-agent/sonnet (artifact review, round 1); the API listens on `127.0.0.1` only in this delivery
- [ ] T085 [follow-up] needs decision: delete expired session tokens at data-model.md:10, raised by claude-agent/sonnet (artifact review, round 1); housekeeping beyond the spec
- [ ] T086 [follow-up] needs decision: a minimum password length in Studio's own `user-add`, and a rate limit on `POST /sessions`, at contracts/cli.md:16, raised by claude-agent/sonnet (artifact review, round 2); hardening beyond the spec
- [ ] T087 [follow-up] needs decision: a way past a container left by a killed `up` other than removing it by hand, at contracts/cli.md:15, raised by claude-agent/sonnet (artifact review, round 2); a new capability
- [x] T088 [follow-up] needs decision: end an updates stream when its token expires, at research.md:35, raised by claude-agent/sonnet (artifact review, round 2); hardening beyond the spec. Resolved by spec 044: every stream checks its token again and closes once it is no longer valid.
- [ ] T089 [follow-up] needs decision: size limits on request bodies and input values, at contracts/api.md:84, raised by claude-agent/sonnet (artifact review, round 2); hardening beyond the spec
- [ ] T090 [follow-up] needs decision: pass PostgreSQL's superuser password to the container other than as a `--env` argument, which `ps` and `docker inspect` show, at apps/cli/src/adapters/docker.ts:30, raised by claude-agent/sonnet (code review, round 1); hardening beyond the spec
- [ ] T091 [follow-up] needs decision: honour Ctrl-C while PostgreSQL or the schema is still starting, instead of after Studio and the Runner start, at apps/cli/src/app/up.ts:120, raised by claude-agent/sonnet (code review, round 1); a new capability
- [ ] T092 [follow-up] needs decision: a size limit on request bodies read before authentication (`maxRequestBodySize`), at apps/studio/src/main.ts:76, raised by claude-agent/sonnet (code review, round 1); joins T089
