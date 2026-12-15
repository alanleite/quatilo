# Tasks: The Runner works across repositories

**Input**: [spec.md](./spec.md), [plan.md](./plan.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/)

**Tests**: Required by the constitution (IV) and the spec (FR-023); each critical invariant gets a proof in `invariant-proofs.md`.

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Contracts (blocking)

- [x] T001 [US1] Add the branch pattern and the optional `code` (`branch`, `prepare` defaulting to `continue`) to `stepRequestSchema` in `packages/contracts/src/domain/runner/step-request.ts`, and the same `code` to the `session.run` payload in `src/domain/types/session-run.ts`
- [x] T002 [US1] Add the optional `code` report and the diagnostics `repository-failed`, `branch-moved`, `code-host-failed` (all `failed`) to `packages/contracts/src/domain/runner/step-result.ts`; the refinement refuses `code` unless `succeeded`; a pull request may come with `pushed: false`
- [x] T003 [P] [US1] Add `run.repositories-prepared`, `run.repository-pushed`, `run.pull-request-ready` to `packages/contracts/src/domain/types/run-events.ts`
- [x] T004 [P] [US2] Create `packages/contracts/src/domain/workspace/services.ts` with the service schema and `validateServices`, exported from `src/index.ts`
- [x] T005 Tests in `packages/contracts/test/`: the request's and payload's `code` (valid, absent, bad branches), the result's `code` rules, the three facts, every services refusal (bad file, duplicate id, duplicate repository, unknown dependency, cycle, unknown key); then `bun run contracts:export`

## Phase 2: Runner domain and ports (blocking)

- [x] T006 [US1] `apps/runner/src/domain/config.ts`: optional `code` (`tokenFile`, `cacheFolder`, `apiUrl` defaulting to `https://api.github.com`)
- [x] T007 [US1] `apps/runner/src/domain/code.ts`: `codeProblems`, `targetsOf`, `shouldPush`, `needsPullRequest`, `commitMessage`, `pullRequestText`, `repositoriesFile`, `codeReport`, `mountProblems` (a path inside a mounted folder); fast tests in `test/domain/code.test.ts` covering R7's table and R13
- [x] T008 [US1] Observation fields `repositories` and `publish`, their diagnostics in `outcome.ts`, `code` in `buildResult`, the three events in `events.ts`; tests in `test/domain/{observation,outcome,result,events}.test.ts`
- [x] T009 [US4] `layout.ts` adds `repos` for a code request; `container-spec.ts` adds one mount per working tree and the `repositories.json` mount only for a code run; tests that an artifact session's layout and mounts are unchanged and that no mount names `git/`, the cache or the token file (CI-003, CI-004)
- [x] T010 [US1] Ports `Repositories` and `CodeHost` in `src/ports.ts`; `RunFolders.writeText` for `input/repositories.json`, with its fake, contract suite and disk adapter

## Phase 3: Fakes and contract suites

- [x] T011 [US1] `src/testing/repositories.fake.ts` and `repositories.contract.ts`: preparation from an absent and an existing branch, `update` clean, with a conflict, on a branch that already holds the base and on an absent branch, `from-scratch`, commit of added, changed and deleted files, ignored files, a symbolic link committed as a link, unchanged, `.git` refused at the root, deep inside and in another letter case and accepted in an ignored folder, a working tree's root replaced by a link refused, `ahead` after each kind of preparation, push creating the branch, push on a moved branch refused (CI-002), push on a branch created meanwhile refused, only `refs/heads/<branch>` changes on the remote (CI-001), an unreachable remote and a missing base fail, two runs preparing the same repository at once
- [x] T012 [P] [US1] `src/testing/code-host.fake.ts` and `code-host.contract.ts`: opens once, finds it the second time, per repository and per base, a failing host
- [x] T013 Run both suites on the fakes in `test/repositories.contract.test.ts` and `test/code-host.contract.test.ts`

## Phase 4: Adapters

- [x] T014 [US1] `src/adapters/git-repositories.ts` per R4 to R10; `test/integration/repositories.contract.test.ts` runs the suite with local bare repositories and checks no `.git` in a working tree, no token in the run folder or the Git data, and that an `ext::` repository is refused
- [x] T015 [P] [US1] `src/adapters/github-code-host.ts` per R11; `test/integration/github-stand-in.ts` serves the two endpoints on `127.0.0.1`; `test/integration/code-host.contract.test.ts` runs the suite on the adapter against it and checks the token header and the `422` answer that lists again

## Phase 5: Use case and commands

- [x] T016 [US1] `run-step.ts`: code checks in `refusal`, preparation after the folder, `repositories.json`, code mounts, publishing after the output per R8, the report in the result, the three events
- [x] T017 [US1] `test/app/code-run.test.ts` with the fakes: one repository end to end, three with edits in two, no change at all, moved branch, two repositories where the first pushes and the second is refused, a retry with no change opening the pull request an earlier attempt could not, `from-scratch` with no change (branch reset, no pull request, start commit the replaced head), failing preparation starts no container, a cancel or the timeout during preparation starts no container, a push whose answer is lost after the remote took it (the attempt fails, the next prepares from the accepted head and ensures the pull request without pushing again), metadata in one repository pushes none, failing code host, session failure, timeout, cancel, lost lease, a cancel between two pushes and invalid output push nothing more (CI-005), request without code unchanged (CI-004), outcome file collected unchanged, no token in events or results
- [x] T018 [US1] `serve.ts`: the workspace check returns the services for the run; `test/app/serve.test.ts` covers a refused code request
- [x] T019 [US4] `main.ts`: config checks for `code` (file, folder, real paths not inside the runs folder, credentials folder or workspace, Git 2.32 or later), reading `services/` with `js-yaml`, composing the two adapters with the token file and the Runner's name; `apps/runner/package.json` adds `js-yaml`

## Phase 6: End to end

- [x] T020 [US4] `run-step.e2e.test.ts`: the paid simple run becomes a code run with a local bare remote and the GitHub stand-in; the probe reports `/run/repos`, Git metadata and the token (CI-003); asserts the pushed commit, the pull request, `outcome.json` unchanged, the report; plus no-model cases: a branch equal to a base, missing services, a token file inside the runs folder, a Runner without `code`, each exit 2
- [x] T021 [P] [US6] `serve.e2e.test.ts`: a code item on a Runner without `code` is refused with `request-invalid` through the real queue, proving the payload's `code` is accepted
- [x] T022 Write `invariant-proofs.md` with the five proofs

## Phase 7: Docs and check

- [x] T023 Docs: runner.md, runs.md, orchestrator.md (settled questions), communication.md, docs/status/build.md (Runner built; services format as built while workspace.md keeps its illustration; Orchestrator page approved), `apps/runner/AGENTS.md`
- [x] T024 Full `bun run check`, one at a time on the shared database; screenshots of changed pages through the browser pool

## Phase 8: Convergence

- [x] T032 [US1] The fact `run.repository-failed` (service, phase, reason), added while implementing so an operator sees why a repository failed next to its diagnostic, is not in spec FR-018: add it to FR-018 (contracts/step-request.md already lists it), from the convergence assessment (unrequested, low)
- [x] T033 [US1] data-model.md names the commit's refusal `metadata` with `paths`, while the port returns `invalid` with `problems`, which also covers a working tree's root that is no longer a folder: align data-model.md with the code (partial, low)

## Follow-ups from review

- [ ] T025 [follow-up] needs decision: scan what a session wrote for secrets, such as the AI provider keys mounted in its container, before committing and pushing it, at specs/015-runner-repositories/spec.md (FR-013), raised by claude-agent/sonnet (artifact review, round 1); a new capability beyond the spec
- [ ] T026 [follow-up] needs decision: send the token only to the code host's own Git host instead of to every HTTPS repository a service names, at specs/015-runner-repositories/research.md (R10), raised by claude-agent/sonnet (artifact review, round 1); hardening beyond the spec, since services come from the company's own workspace
- [ ] T027 [follow-up] needs decision: collect garbage in the repository cache, which `gc.auto=0` lets grow, at specs/015-runner-repositories/research.md (R5), raised by claude-agent/sonnet (artifact review, round 1); a new mechanism
- [ ] T028 [follow-up] needs decision: normalise repositories (a trailing `.git` or `/`, letter case) before refusing two services with the same one, at packages/contracts services validation (spec FR-002), raised by claude-agent/sonnet (artifact review, round 1); hardening beyond the spec
- [ ] T029 [follow-up] needs decision: bound preparation's Git commands by the session's timeout instead of their own ten-minute limit, at specs/015-runner-repositories/research.md (R14), raised by claude-agent/sonnet (artifact review, round 1); a design change
- [ ] T030 [follow-up] needs decision: remove the `refs/quatilo/<run>/…` refs a Runner killed between its fetch and their deletion leaves in the cache, at specs/015-runner-repositories/research.md (R5), raised by claude-agent/sonnet (artifact review, round 2); they only keep objects alive
- [ ] T031 [follow-up] needs decision: a `.gitattributes` or `.gitignore` a session writes can keep files out of its commit, at specs/015-runner-repositories/research.md (R7), raised by claude-agent/sonnet (artifact review, round 2); the Runner judges nothing the session wrote
