# Implementation Plan: The Runner works across repositories

**Git Branch**: `015-runner-repositories` | **Feature Directory**: `specs/015-runner-repositories` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/015-runner-repositories/spec.md`

**Status**: Delegated mode; the lead's description is the decision for the open questions it settles, and the pull request asks the maintainer to confirm them

## Summary

A step request may carry `code`: the artifact's branch and how to prepare it. The Runner then reads every service of its workspace, prepares each repository in the run folder from a cached clone, mounts the working trees with no Git metadata, and after a session that succeeded commits, pushes only to the branch on the head it prepared, and ensures each pushed repository's pull request through the code host. The result reports each repository; the outcome file is one more output file. A request without `code` runs exactly as before.

- **Contracts** (research R1, R2): `code` on the step request and `session.run`, `code` on the result, three diagnostics, three facts, the services format.
- **Ports** (R3): `Repositories` (Git) and `CodeHost` (GitHub), each with a fake and a contract suite.
- **Git** (R4 to R10): working trees and Git data apart; a bare cache with alternates; `--force-with-lease` for the head check; `--no-commit` merges for `update`.
- **Use case** (R8, R13, R14): validation, preparation, mounts, publishing after the output.
- **Tests** (R12): local bare repositories, a GitHub stand-in, no new paid request.
- **Docs**: runner.md, runs.md, orchestrator.md, communication.md, Build status (with the services format as built, while workspace.md keeps it as an illustration), `apps/runner/AGENTS.md`.

## Technical Context

**Language/Version**: TypeScript and Bun 1.4.5 (see `docs/architecture/decisions.md`)

**Primary Dependencies**: none new to the repository. The Runner adds `js-yaml` 5.5.0, which Studio already uses, to read `services/`. The `git` command on the Runner's machine (2.32 or later, research R10; 2.39 on the development machine), run by the `Repositories` adapter only.

**Storage**: The run folder gains `repos/<id>/`, `git/<id>/` and `input/repositories.json`; a cache folder named in the configuration holds one bare clone per repository. No database change: results and facts keep their tables.

**Testing**: Fast tests for the domain and the use case with the fakes; the `Repositories` contract suite on the fake and on real Git with local bare repositories; the `CodeHost` contract suite on the fake and on the GitHub adapter against a local stand-in; end-to-end `run-step` and `serve` tests, where only the existing paid run calls a model.

**Critical invariants** (spec CI-001 to CI-005). Each proof breaks the behavior in a scratch change, runs the test, records the failure and restores it, in `invariant-proofs.md`:

- CI-001, only the artifact's branch: `test/domain/code.test.ts` (a branch equal to a base is refused) and the `Repositories` contract suite (the push names only `refs/heads/<branch>`). Proof: drop the base-branch check, and the refusal test fails; push to the base in the adapter, and the suite's remote-refs check fails.
- CI-002, the prepared head: the `Repositories` contract suite, "a moved branch refuses the push", on real Git. Proof: push with `--force` instead of `--force-with-lease`, and the test fails.
- CI-003, no Git and no token in the container: `test/domain/container-spec.test.ts` (mounts) and the paid `run-step` run's probe. Proof: mount `git/` too, and both fail.
- CI-004, artifact sessions unchanged: the existing Runner and Studio suites, and `test/app/code-run.test.ts` "a request without code". Proof: always add the repositories' mounts, and the container-spec and run tests fail.
- CI-005, nothing pushed unless the run succeeds: `test/app/code-run.test.ts`, sessions that fail, time out, are cancelled, lose their lease and have invalid output, and a cancel between two pushes. Proof: publish before checking the output, and the output-invalid case pushes.

**Target Platform**: Bun 1.4.5 on macOS (Colima) or Linux, with Docker, Git and PostgreSQL.

**Project Type**: The Runner component and the shared contracts package.

**Performance Goals**: A second preparation of an unchanged repository fetches nothing new; the use case prepares repositories one after another.

**Constraints**: No test reaches GitHub, a network code host or staging; no new paid request; the step request and result stay version 1 with optional fields; Studio unchanged.

**Scale/Scope**: A handful of services per workspace in the Pilot.

## Constitution Check

Gate passed before research and again after design.

- **I. Platform, Not Methodology**: Pass. The Runner prepares and pushes whatever the request names; which steps ask for `update` or `from-scratch` is each company's execution, in the Orchestrator.
- **II. AI Builds, People Decide**: Pass. Nobody reviews the code; the Runner commits what the session wrote and approves nothing; the pull request is opened, never approved or merged, by the Runner.
- **III. Only Approved Work Runs**: Pass. Every push and pull request is a fact naming the run; the result names both commits per repository.
- **IV. Deterministic Validation**: Pass. Failure paths tested: moved branch, branch created meanwhile, unreachable remote, missing base, nested repository, failing code host, session failure, cancel, invalid output, invalid services, branch equal to a base. A push whose answer is lost is never retried blindly: the next attempt prepares from what the remote holds and pushes with the lease.
- **V. Safe Effects in Production**: Not applicable; nothing deploys.
- **VI. Isolated, Least-Access Agent Sessions**: Pass, with evidence: the session gains only its working trees; Git data, clones and the token stay outside every mount, proven in a real container (CI-003). The container keeps today's open network access, a known gap until the Foundation.
- **VII. Open, Vendor-Neutral and API-First**: Pass. The code host is a port; GitHub is its first adapter, as decided; real GitHub is unverified by tests and said so.
- **VIII. Evidence Over Claims**: Pass. The pull request carries the full check, the invariant proofs, and states that pushing to and opening pull requests on real GitHub is not exercised.
- **IX. Simplicity and Small Steps**: Pass. Two ports that decisions.md and code.md already call for (Git, the code host), with fakes and suites; no new package; one shared schema file in `packages/contracts` (R2).

## Project Structure

### Documentation (this feature)

```text
specs/015-runner-repositories/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── contracts/
│   ├── step-request.md
│   └── workspace-services.md
├── checklists/requirements.md
├── tasks.md
└── invariant-proofs.md      (written during implementation)
```

### Source Code (repository root)

```text
packages/contracts/
  src/domain/runner/step-request.ts      code part, branch pattern
  src/domain/runner/step-result.ts       code report, three diagnostics
  src/domain/types/session-run.ts        code part in the payload
  src/domain/types/run-events.ts         three facts
  src/domain/workspace/services.ts       service schema, validateServices (new)
  src/index.ts                           exports
  schemas/                               exported JSON Schemas
  test/                                  schema and services tests

apps/runner/
  src/domain/code.ts                     code request checks, targets, commit message, push rule, report (new)
  src/domain/{config,layout,container-spec,events,observation,outcome,result}.ts
  src/ports.ts                           Repositories, CodeHost
  src/app/run-step.ts                    prepare before the container, publish after the output
  src/app/serve.ts                       the services from the workspace check
  src/adapters/git-repositories.ts       (new)
  src/adapters/github-code-host.ts       (new)
  src/testing/repositories.{fake,contract}.ts, code-host.{fake,contract}.ts  (new)
  src/main.ts                            config checks, services reading, composition
  test/domain/code.test.ts, test/app/code-run.test.ts, test/*.contract.test.ts
  test/integration/repositories.contract.test.ts, code-host.contract.test.ts, github-stand-in.ts
  test/integration/run-step.e2e.test.ts, serve.e2e.test.ts
  test/fixtures/workspace/scripts/{probe,edit-repos}.sh
```

**Structure Decision**: The Runner's existing hexagonal layout; two new ports and their adapters; the shared services schema in `packages/contracts`.

## Complexity Tracking

| Addition | Why needed | Simpler alternative rejected because |
| -------- | ---------- | ------------------------------------ |
| `git` command on the Runner's machine | Decided: code moves through Git (decisions.md) | A Git library adds a dependency and differs from the Git companies run |
| Services schema in `packages/contracts` | Two components read the same files (spec FR-003) | A copy in each component would drift |
