# Implementation Plan: The First Runner

**Git Branch**: `004-runner` | **Feature Directory**: `specs/004-runner` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/004-runner/spec.md`

**Status**: Waiting for the maintainer's approval

## Summary

The Runner component, `apps/runner`, gets its first working version: `runner run-step` reads a step request from a file, runs one hardened OpenCode container for it, and writes a result file, as `docs/architecture/runner.md` (the page) describes.

- **The proof first, then a stop** (spec US1, FR-039, FR-040; research R1): the first phase builds the Docker and OpenCode adapters with their contract suites and a proof test that drives PoC-01 to PoC-10 through them, on two paid models of two providers. Its report, `poc-report.md`, settles the page's open items: the image and version, the credentials format, the end signal with subagents and missing token counts. The page and `docs/architecture/decisions.md` are updated to match. **The work stops there until Alan approves the report**; a failed criterion stops it as well and goes back to the maintainer.
- **Code structure** (`docs/architecture/code.md`): the pure domain validates the request and the configuration, builds the run folder layout and the container spec, decides whether a run is finished, decides the outcome with the fixed precedence, and builds the result, the evidence document and the usage. One use case, `runStep`, performs each step through the page's eight ports: WorkSource, ContentStore, RunFolders, Containers, AgentSession, RunEvents, Clock and Ids. Each port has a real adapter, an in-memory fake and one contract suite. `src/main.ts` parses the arguments, turns Ctrl-C and SIGTERM into a cancellation record and composes the adapters.
- **Adapters**:
  - the local step and result files;
  - a folder content store with atomic writes;
  - run folders on disk, holding one SQLite lock per place under the limit, freed by the OS when a process dies (research R5);
  - Docker through its command line (research R2);
  - OpenCode's server over HTTP, polled for complete snapshots (research R3, R4);
  - JSON lines on standard output;
  - the system clock with sleep;
  - random UUIDs.
- **Tests**:
  - Fast tests cover every rule with values and fakes.
  - Integration tests run each contract suite on its real adapter, plus the end-to-end tests of the command, on Docker, the pinned image and two paid models.
  - About 46 model requests per full check, with a ceiling of 60 (research R7).
- **Docs**: the page's Status and open items, `decisions.md`, `overview.md`, How we work, `AGENTS.md`, `.env.example` and `apps/runner/AGENTS.md`.

## Technical Context

**Language/Version**: TypeScript and Bun 1.4.5 (see `docs/architecture/decisions.md`)

**Primary Dependencies**:

- `zod` 4.6.7, exact pin, MIT, as in `packages/contracts` (research R8).
- `@quatilo/contracts`, a workspace dependency: the step request and result schemas live there so Studio imports them too (decided by the lead on 2026-12-05). This changes `packages/contracts` with new exports only, outside its event registry.
- Bun's built-ins only for the rest: `Bun.spawn` for Docker, `fetch` for OpenCode, `bun:sqlite` for the place locks, `node:fs` for files. No new library.
- External, not npm: Docker (Colima on macOS) and the official OpenCode image, pinned by the proof's report and pulled by `bun run runner:image`; two paid model providers.
- Dev only: `@types/bun` 1.4.5.

**Storage**: Files only: the step request, the result, the configuration, the content store folder, the run folders and the place locks. No PostgreSQL in this feature.

**Testing**:

- Fast tests in `apps/runner/test/`, with no Docker, image, credentials or network: the domain, `runStep` with the fakes, and each fake against its contract suite.
- Integration tests in `apps/runner/test/integration/`:
  - each contract suite on its real adapter;
  - the end-to-end tests, which start `src/main.ts` as a process.
- They need Docker, the pinned image and `RUNNER_TEST_AI_CREDENTIALS`, and fail, never skip, when any is missing (FR-043, FR-047).
- Every container and folder they create is removed, and an after-suite check lists the Runner's containers and the test runs folder (FR-044).
- `bun run check` runs everything; `bun run check:fast` and the commit hook run the fast tests.
- Paid requests: about 46 per full check, ceiling 60, table in research R7. The proof, `test/integration/poc.proof.ts`, is not a `*.test.ts` file, so the full check never runs it; `bun run runner:poc` runs it, about 160 requests once.

**Critical invariants** (spec CI-001 to CI-007). Each proof breaks the behavior in a scratch change, runs the test, records the failure and restores it (task T059):

- CI-001, unknown is never succeeded: `test/domain/outcome.test.ts` feeds `decideOutcome` every observation field as `unknown`, one at a time, and never gets `succeeded`. Proof: make `decideOutcome` treat an `unknown` removal as `gone`.
- CI-002, wait for every session: `test/domain/finished.test.ts`, covering a child active, an undelivered report, a running job, an incomplete snapshot and a grandchild, plus the `runStep` test that expects two finished snapshots. Proof: drop the `undelivered` check from `isFinished`.
- CI-003, instructions sent once: `test/app/send.test.ts` makes the fake fail the send with arrival unknown, arrived and not arrived, and counts sends: 1, 1 and 2. Proof: resend on `unknown`.
- CI-004, absence proven: `test/app/remove.test.ts` makes removal fail, the listing return the container and the listing fail, each giving `container-not-removed`. The Containers contract suite proves on Docker that a removed container's listing is empty. Proof: treat a failed listing as empty.
- CI-005, output never follows links: `test/integration/run-folders.contract.test.ts` lists as `other` a link under `output/files/`, an `output/fields.json` that is a link and an `output/files` that is a link, and the end-to-end `output-invalid` run stores and returns nothing from their targets. Proof: let the listing follow links.
- CI-006, least access: `test/domain/container-spec.test.ts` checks every mount mode and option against the page. The Containers contract suite inspects a real container's mounts and options. PoC-04 probes from inside a session. Proof: make the workspace mount writable.
- CI-007, content by hash: `test/app/prepare.test.ts` gives the fake store a mismatching file and expects `content-mismatch` with no container. The ContentStore contract suite proves that a failed write leaves no file under the name. Proof: skip the hash check on read.

**Target Platform**: Bun 1.4.5 on an engineer's macOS (Colima) or Linux machine, with Docker.

**Project Type**: Command-line application, the Runner component.

**Performance Goals**: None beyond the spec: one-second polling, a result within the stop grace plus 15 seconds after a stop (SC-010).

**Constraints**:

- The image is never pulled by the Runner.
- The OpenCode port listens on `127.0.0.1` only.
- The domain and the use case never read the clock, timers, the process or the network.
- No retry of a paid test.
- `packages/*` changes only by the step request and result schemas added to `packages/contracts`.

**Scale/Scope**: One app; 8 ports, each with an adapter, a fake and a contract suite; about 10 domain modules; 1 use case; 1 test workspace; 3 package scripts (`runner`, `runner:image`, `runner:poc`).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Result | Evidence |
|-----------|--------|----------|
| I. Platform, Not Methodology | Pass | The Runner knows no flow or step: instructions, skill, model and artifacts come in the request, and agents and their models come from the workspace (page, "What it does"). |
| II. AI Builds, People Decide | Pass | The Runner records no version and approves nothing. It uploads content by hash and returns a result for the requester to judge. It never grants a permission a session asks for (FR-023). |
| III. Only Approved Work Runs | Not applicable | No plan is executed. The run events and the evidence are the record of what ran. |
| IV. Deterministic Validation; Unknown Is Not Success | Pass, with a stated risk | The outcome is one pure function, and unknown never gives `succeeded` (CI-001). Failure paths are tested: invalid requests, missing and mismatching content, a missing image, a container that fails, out of memory, an unconfirmed prompt, an unreachable session, a timeout, a cancel, invalid output, a store failure, a container not removed. Risk: tests on paid models depend on a model calling one tool. Assertions are structural and each session runs one simple script (research R7), so such a failure shows as a failed test, never as a pass. No paid test is retried. |
| V. Safe Effects in Production | Not applicable | Nothing runs in production; the only effect outside the machine is the provider calls, whose cost the plan states. |
| VI. Isolated, Least-Access Agent Sessions | Pass, with a known gap | Each run has its own hardened container. The mounts are read-only except the output, the root is read-only, no capability, no new privileges, limits from the configuration and the port on loopback (CI-006). Access is proven from inside a session (PoC-04), not inferred from the container. Known gap, decided on the page: open network and readable credentials until isolation. The proof's report records it, and Alan accepted credentials in the evidence for now, with a follow-up. The Runner returns results and evidence and judges nothing. |
| VII. Open, Vendor-Neutral and API-First | Pass | Providers are reached through OpenCode and named only in the test workspace and test requests. Two providers are used, so nothing assumes one. Dependencies: `zod` (MIT), Docker and the OpenCode image (MIT), stated with the providers' costs (research R7). |
| VIII. Evidence Over Claims | Pass | The proof's report labels each criterion automated or manual and names what remains unverified. The critical invariants have mutation proofs (T059). The pull request carries the summarized full check, with the paid request count, and screenshots of changed pages. |
| IX. Simplicity and Small Steps | Pass | One app, one use case, the page's eight ports and no new library. Docker runs through its command line and the place lock uses `bun:sqlite`, both built in. The proof's code becomes the adapters (research R1). Polling replaces an event stream (research R3). |
| Code rules (`docs/architecture/code.md`) | Pass, with one placement noted | No classes; errors as values; `lint` and `architecture:check` pass. The end-to-end tests live in `test/integration/` although they test the composition in `main.ts`, not one adapter (Complexity Tracking). |

**Constraints**:

- **Owning component**: every behavior belongs to the Runner. Nothing calls Studio or the Orchestrator, and nothing is imported from another app.
- **Vocabulary**: the page's terms. "Place under the limit" is defined on the page ("Several runs at once").
- **Decisions**: TypeScript and Bun, the official OpenCode image in a container, evidence by hash, credentials as a read-only file, providers through OpenCode, hexagonal code with fakes and contract suites. The proof's report updates "Agent execution" in `docs/architecture/decisions.md` once Alan approves it (FR-041).
- **Technology and secrets**: no new cross-cutting technology. The test credentials stay outside the repository; only the variable's name is in `.env.example`.

**Post-design re-check**: Pass. The only deviation is in Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/004-runner/
├── spec.md
├── plan.md               # this file
├── research.md           # decisions R1–R12, the paid request budget
├── data-model.md         # domain types, outcome table, lifecycle
├── quickstart.md         # validation guide
├── contracts/
│   └── cli.md            # what the page leaves to the implementation
├── poc-report.md         # written by the proof (T014)
├── checklists/
│   └── requirements.md
└── tasks.md              # /speckit.tasks
```

### Source Code (repository root)

```text
apps/runner/
├── package.json          # @quatilo/runner; scripts runner, runner:image, runner:poc; zod 4.6.7; dev @types/bun 1.4.5
├── AGENTS.md             # updated: what the Runner does now, the test needs (Docker, image, credentials), paid requests
├── src/
│   ├── domain/
│   │   ├── names.ts          # safe names, run name, container name
│   │   ├── request.ts        # StepRequest schema, validateRequest
│   │   ├── config.ts         # RunnerConfig schema with defaults, validateConfig
│   │   ├── layout.ts         # runLayout: files to write in the run folder
│   │   ├── container-spec.ts # containerSpec: mounts, options, limits, labels
│   │   ├── finished.ts       # Snapshot, isFinished
│   │   ├── observation.ts    # Observation and its builders
│   │   ├── outcome.ts        # decideOutcome with the precedence
│   │   ├── output.ts         # decideOutput, fields
│   │   ├── evidence.ts       # SessionRecord, sumUsage, evidenceDocument
│   │   ├── result.ts         # buildResult
│   │   └── events.ts         # RunEvent builders
│   ├── ports.ts              # WorkSource, ContentStore, RunFolders, Containers, AgentSession, RunEvents, Clock, Ids
│   ├── app/
│   │   └── run-step.ts       # runStep(ports, config, cancellation)(): validate, place, prepare, start, send, wait, stop, collect, remove, return
│   ├── adapters/
│   │   ├── local-work-source.ts   # reads --step, writes --out exclusively
│   │   ├── folder-content-store.ts
│   │   ├── disk-run-folders.ts    # folders, listing with lstat, SQLite place locks
│   │   ├── docker-containers.ts   # docker command line
│   │   ├── opencode-session.ts    # OpenCode server over HTTP
│   │   ├── stdout-run-events.ts
│   │   ├── system-clock.ts        # now, sleep
│   │   └── uuid-ids.ts
│   ├── testing/                    # <port>.fake.ts and <port>.contract.ts for each of the eight ports
│   └── main.ts                     # arguments, configuration file, signals → cancellation, composition, exit code
└── test/
    ├── domain/                     # fast: one file per domain module
    ├── app/                        # fast: runStep with the fakes, one file per phase group
    ├── <port>.contract.test.ts     # fast: each suite on its fake
    ├── fixtures/
    │   ├── workspace/              # .opencode/ with opencode.json, agents child-a and child-b, skills write-output, orchestrate, probe, wait, link, eat-memory, ask; scripts/ they run
    │   └── requests.ts             # request and config builders
    └── integration/
        ├── setup.ts                # needs Docker, the image and RUNNER_TEST_AI_CREDENTIALS, or fails naming the missing one; after-suite leak check
        ├── <port>.contract.test.ts # each suite on its real adapter
        ├── poc.proof.ts            # the proof, PoC-01 to PoC-10, run only by runner:poc (research R1)
        └── run-step.e2e.test.ts    # the command as a process, the runs of research R7

package.json              # + runner, runner:image, runner:poc forwarded to apps/runner
.env.example              # + RUNNER_TEST_AI_CREDENTIALS
AGENTS.md                 # merge gate needs Docker, the image and the test credentials (done with the clarifications)
docs/contributing/how-we-work.md   # Runner tests paragraph (done with the clarifications); updated with the proof's real numbers
docs/architecture/runner.md        # Status, Not decided yet after the proof
docs/architecture/decisions.md     # Agent execution, credentials format after the proof
docs/architecture/overview.md      # "The final Runner image" after the proof
bun.lock
```

**Ports** (all in `apps/runner/src/ports.ts`; each with `src/testing/<port>.fake.ts`, `src/testing/<port>.contract.ts`, `test/<port>.contract.test.ts` on the fake and `test/integration/<port>.contract.test.ts` on the adapter):

| Port | Functions (outline) | Adapter |
| ---- | ------------------- | ------- |
| WorkSource | `read()` → raw request or unreadable; `write(result)` → written or failed (refuses an existing file) | `local-work-source.ts` |
| ContentStore | `read(hash)` → bytes, missing or mismatch; `write(bytes)` → hash or failed | `folder-content-store.ts` |
| RunFolders | `takePlace(cancellation)` → place, cancelled, or failed when the places cannot be written or locked for any reason other than another run holding them (`runner-failed`); `release(place)`; `exists(name)`; `create(name, layout, read)` → path or failed, creating the folder exclusively and never touching one it did not create; `listOutput(name)` → entries, without following links (data-model.md Output); `readOutput(name, path)` → bytes, opened without following links; `remove(name)`, only for a folder this process created; `path(name)` | `disk-run-folders.ts` |
| Containers | `imageExists(image)` → present, missing or unknown; `exists(name)`; `start(spec)` → endpoint or failed; `state(name)` → running, exited (code, oom) or missing; `stop(name)`; `remove(name)`; `list(name)` → names or failed | `docker-containers.ts` |
| AgentSession | `ready(endpoint)`; `create(endpoint, model, contextLimit)`; `send(session, instructions, skill)` → sent or failed with arrival unknown; `arrival(session)` → arrived, not arrived or unknown; `snapshot(main)` → Snapshot; `refuse(pending)` for a permission request or a question; `stopAll(main)`; `read(session)` → SessionRecord or unreadable | `opencode-session.ts` |
| RunEvents | `emit(event)` | `stdout-run-events.ts` |
| Clock | `now()` → ISO time and milliseconds; `sleep(ms, cancel)`, ended at once by a cancel | `system-clock.ts` |
| Ids | `next()` → UUID | `uuid-ids.ts` |

**Structure Decision**: Everything is in `apps/runner`, in the layout of `docs/architecture/code.md`, with no new package; nothing crosses components yet. The root gains three forwarded scripts and the test variable. `scripts/typecheck.ts` and `scripts/check-architecture.ts` find the app by themselves. The fakes of AgentSession and Containers script sessions, children, exits and failures, so every outcome is reached in the fast tests.

## The proof and its stop point

Done: Alan approved the report on 2026-12-05 once PoC-07 passed 20 of 20 on the final image. The decisions below were applied to the page, `docs/architecture/decisions.md`, `docs/architecture/overview.md` and `docs/product/workspace.md`, and the code follows them: the session image, V2 routes, the credentials folder (`credentialsFolder`), the server password and the context limit in `ContainerSpec.env`, and the V2 end signal in `Snapshot`.

Phase 2 of `tasks.md` (T005 to T015) is the whole proof. It ends with T015, **Stop: Alan approves the proof's report**. No task of Phase 3 or later starts before that approval, and a failed criterion stops the work at FR-040. What the proof decides changes only these places, named in T014 and, for the decisions and overview pages, in T015 after the approval:

- The credentials format: the configuration's `credentialsFile` stays a path to a file or becomes a folder. `container-spec.ts`, the page's folder layout and the configuration section change with it.
- The end signal: the fields of `Snapshot` and `isFinished`.
- The image, its version and digest: `runner:image`, the test configuration, the page and `decisions.md`.
- Token counts: how `read` maps usage, and whether an absent count can be observed.
- Permission requests and questions: how `refuse` replies to each.
- The user inside the container, and whether the engineer can read and delete what the session wrote and the session can read a credentials file of mode `0600`; what the proof cannot check on the other platform (macOS or Linux) is marked unverified.

## Acceptance Mapping

Paths are under `apps/runner/`. "e2e" is `test/integration/run-step.e2e.test.ts`; "contract" is a port's suite in `src/testing/<port>.contract.ts`, run on its fake by `test/<port>.contract.test.ts` (fast) and on its adapter by `test/integration/<port>.contract.test.ts`.

| Spec item | Proven by |
| --------- | --------- |
| US1, PoC-01 to PoC-12, FR-039 to FR-041, SC-002 | `test/integration/poc.proof.ts` via `bun run runner:poc`, twice, PoC-07 with 20 repetitions; `poc-report.md`; Alan's approval (T015) |
| US2-1, US2-5, US2-6, FR-008, FR-010, FR-026 to FR-028, FR-032, FR-033 | `test/app/run-step.test.ts` with the fakes, including a file the store already holds; ContentStore contract (the same content written twice keeps one file); e2e simple run |
| US2-2, FR-009, FR-013 | `test/domain/layout.test.ts`, `test/domain/container-spec.test.ts`; PoC-04 probe in the e2e simple run |
| US2-3, US2-4, FR-028 | `test/domain/output.test.ts` (`fields`); `test/app/run-step.test.ts`: fields `null` when not expected or not a JSON object; e2e simple run with `expectFields` true |
| US2-7 | `test/app/run-step.test.ts`: an empty output is `succeeded` |
| US3-1 to US3-3, US3-6, FR-019, FR-020, CI-002, SC-004 | `test/domain/finished.test.ts`; `test/app/wait.test.ts`; e2e subagent run |
| US3-4, US3-5, FR-026 | `test/domain/evidence.test.ts`; `test/app/run-step.test.ts` with a failing child; e2e subagent run |
| US4-1, US4-2, US4-15, US4-16, FR-003 to FR-006, SC-012 | `test/domain/request.test.ts`, `test/domain/config.test.ts`, `test/app/validate.test.ts` (run folder or container taken); e2e, with no model: invalid request, invalid arguments and configuration, missing workspace or store folder, existing `--out`, missing skill, which `src/main.ts` checks before `runStep` starts |
| US4-3, US4-4, CI-007, SC-009 | `test/app/prepare.test.ts`; ContentStore contract |
| US4-5, FR-012 | `test/app/start.test.ts`; Containers contract on a missing image; e2e image missing (no model) |
| US4-6, FR-015, FR-017 | `test/app/start.test.ts` (start failed, never ready, exited before ready or during the wait, killed for memory, a process killed for memory in a container that runs on); Containers contract; e2e memory run and container killed |
| US4-7 | `test/app/run-step.test.ts`: a main session error gives `session-error`, and with children running it ends the wait, stops them and reads the evidence; `test/domain/finished.test.ts` |
| US4-8, CI-005, SC-007 | `test/domain/output.test.ts`; `test/app/run-step.test.ts` (nothing stored from an output with a link); RunFolders contract on links under `output/files/`, as `fields.json` and as `output/files`; e2e link run |
| US4-9, FR-022 | `test/app/run-step.test.ts` with the fake clock: unanswering past the unreachable grace, and for less than it |
| US4-10, FR-018, CI-003, SC-005 | `test/app/send.test.ts`; PoC-02 |
| US4-11, FR-029, CI-004, SC-006 | `test/app/remove.test.ts`; Containers contract |
| US4-12, FR-030, FR-031, CI-001, SC-003 | `test/domain/outcome.test.ts`; `test/domain/result.test.ts` (output only on `succeeded`) |
| US4-13, US4-14, FR-011, FR-032 | `test/app/run-step.test.ts` with failing fakes; WorkSource contract (existing file refused) |
| US5-1, US5-2, FR-021, FR-024, SC-010 | `test/app/stop.test.ts` with the fake clock; e2e timeout run; PoC-09 |
| US5-3 to US5-6, FR-025 | `test/app/stop.test.ts` (cancel at every phase, second signal); e2e signal run |
| US6-1, US6-3, US6-4, FR-007, FR-036, SC-011 | `test/app/place.test.ts` (waiting for a place, subagents under a limit of one, a cancel while waiting); `test/app/stop.test.ts` (a cancel while waiting for a place); e2e limit run |
| US6-2 | `test/domain/container-spec.test.ts` (a container mounts only its own run folder); `test/domain/layout.test.ts`; e2e limit run (each result lists only its own files) |
| US6-5, FR-035 | RunFolders contract (a place held by a process that is killed is free again) |
| US7-1, US7-2, FR-033 | `test/app/run-step.test.ts` with and without keep, for a succeeded and a failed run; e2e simple run with `--keep` |
| FR-001, FR-002 | e2e: argument and configuration errors; `test/app/run-step.test.ts` exit codes |
| FR-014, CI-006, SC-008 | `test/domain/container-spec.test.ts`; Containers contract inspects options; PoC-04 |
| FR-016, FR-023 | `test/app/send.test.ts`, `test/app/wait.test.ts`; PoC-10; e2e permission run |
| FR-034 | ContentStore contract |
| FR-037 | `test/domain/events.test.ts`; RunEvents contract; e2e checks the event types |
| FR-038 | `bun run architecture:check`, `bun run lint`; every contract test |
| FR-042, FR-043, FR-044, FR-047, SC-013 | `test/integration/setup.ts` fails naming a missing prerequisite; after-suite leak check; `bun run check` |
| FR-045 | `bun run runner:image` |
| SC-015 | `test/integration/paid-requests.ts`, used by the e2e and the AgentSession integration contract: each run's assistant steps and tokens, uncounted runs listed, failing above 60 |
| FR-046, SC-014 | Docs updated (T014, T056, T057); T058; `bun run docs:check`; screenshots |
| SC-001 | Each test asserts exact outcomes, diagnostics, files and counts, so removing the behavior fails it |

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| End-to-end tests in `test/integration/` test the composition in `src/main.ts`, not one adapter (`docs/architecture/code.md`: "Only adapters are tested here") | The spec requires end-to-end proof on real Docker, OpenCode and models (SC-002, SC-004, SC-007, SC-010, SC-011). They start the command as a process and import no adapter, so the fast tests stay free of infrastructure | A folder outside `integration` would make the fast check and the commit hook run them; a separate script outside the workspace runs nothing in `bun run check` |
