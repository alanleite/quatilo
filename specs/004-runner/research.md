# Research: The First Runner

Each entry records a decision the plan needs, why, and what else was weighed. What the proof of concept decides is marked as such: the plan fixes how it is decided and what each answer changes, not the answer.

## R1. The proof of concept is the first cut of two adapters

- **Decision**: The proof is written as the first version of the Containers adapter (Docker) and the AgentSession adapter (OpenCode over HTTP), with their contract suites, plus one adapter test file, `apps/runner/test/integration/poc.proof.ts`, that drives PoC-01 to PoC-10 through those two adapters. Its name keeps it out of `bun test`'s pattern, so the full check does not run it; `bun run runner:poc` runs it by path, with `RUNNER_POC_REPEAT=20` for PoC-07. The report is `specs/004-runner/poc-report.md`.
- **Rationale**: The proof's code becomes the adapters the rest of the work needs, instead of a throwaway script. Tests in `test/integration/` test adapters, which is what the proof observes: what Docker and OpenCode let the adapters see and do. A script in `scripts/` could not import the app (`docs/architecture/code.md`: nothing imports an app).
- **Alternatives**: A standalone script in `scripts/` (refused by the import rules); a throwaway spike outside the repository (not reproducible, PoC-12).
- **Exploration first**: before writing the adapters, the task may run throwaway commands against the image in the scratch folder; only the adapters, the fixture workspace and the report stay.

## R2. Docker through its command line

- **Decision**: The Docker adapter runs the `docker` command line with `Bun.spawn`: `docker image inspect`, `docker run --detach --pull never --read-only --cap-drop ALL --security-opt no-new-privileges --cpus --memory --memory-swap --pids-limit --tmpfs … --mount … -p 127.0.0.1::<port> --label quatilo.runner=1 --name …`, `docker port`, `docker inspect` (state, exit code, `OOMKilled`), `docker rm --force`, which stops and removes the container in one call, and `docker ps --all --filter name=^/<name>$ --format`.
- **Process group**: the adapter starts each `docker` command in its own process group, so a second Ctrl-C in the terminal reaches only the Runner and never kills a `docker rm` in flight (FR-025).
- **Docker not answering**: `imageExists` returns `present`, `missing` or `unknown`; `unknown`, such as when Docker is not running, gives `container-failed`, never `image-missing`.
- **A command that never ends**: each `docker` command has a fixed time limit, 120 seconds for `docker run` and 60 seconds for the others; past it the adapter kills the command's process group and answers as for a failed command (`unknown` or `failed`), so a stalled Docker daemon or virtual machine never blocks the timeout, a cancel or the cleanup.
- **Rationale**: The engineer's Docker, Colima on macOS, is reached the same way as by hand; no library is added. `--pull never` gives "never pull" from Docker itself, and `docker ps --all` with an anchored name filter is the absence proof of the page.
- **Alternatives**: The Engine API over the socket, with or without a client library: more code, a socket path that differs between Colima and Linux, and no gain for one container per run.

## R3. OpenCode's server endpoints the Runner uses

- **Decision**: The AgentSession adapter talks to `opencode serve` inside the container through the published loopback port, using the server's HTTP API: create a session, send a prompt with the skill, read a session's messages, list sessions by parent, list active sessions, list a session's inbox, list and reply to permission requests and to questions a session asks the person (OpenCode's forms), and interrupt a session. Which exact routes and fields carry "running", "undelivered" and token counts is decided by the proof (PoC-01, PoC-02, PoC-07, PoC-08, PoC-10) and written into the report and the adapter's contract suite.
- **Rationale**: OpenCode's published API (opencode.ai/docs/api, read 2026-12-05) lists `GET /api/session/active`, `GET /api/session/{id}/inbox`, `POST /api/session/{id}/interrupt`, `GET /api/session/{id}/message`, `GET /api/session/{id}/permission` with replies `once`, `always` and `reject`, and background jobs of kind `subagent` with status `running`, `completed`, `error` or `cancelled`. These match what the page relies on, but several routes are marked experimental, so the proof pins the image and records the routes it used.
- **Alternatives**: The event stream (`GET /api/event`): useful to wake early, but a lost event would hide an end; the Runner polls snapshots instead and may add the stream later.

## R4. When a run is finished

- **Decision**: The domain function `isFinished(snapshot)` returns finished only when the snapshot is complete, the main session is idle, no session of the run is active, no session has an undelivered inbox item, and no subagent job is running. The use case polls a snapshot every second (Clock port) and needs two consecutive finished snapshots, one second apart, before it collects. Any field it cannot read makes the snapshot incomplete, which is never finished. A main session that OpenCode reports ended in error ends the wait at once: no report can reach it any more, so the Runner stops every session, reads the evidence within the stop grace as after a timeout, removes the container and returns `session-error`.
- **Rationale**: The page's end signal (no running session and no report waiting) is a conjunction of several reads that are not taken atomically; two agreeing snapshots close the gap between a child going idle and its report being enqueued, and PoC-07 proves it over 20 runs. If the proof shows a gap that this does not close, FR-040 stops the work.
- **Alternatives**: Trusting the main session's idle state alone (the page refuses it); the event stream alone (R3).

## R5. Places under the limit: one SQLite lock per place

- **Decision**: The RunFolders adapter keeps `places/0.lock` to `places/<n-1>.lock` in the runs folder, where n is `runsAtOnce`. A command takes a place by opening one of these files with `bun:sqlite`, `busy_timeout` 0, and holding `BEGIN EXCLUSIVE` until the run ends; it tries each place in order and, when all are taken, waits one second (Clock port) and tries again, checking for a cancel between tries. Only SQLite's lock contention (`SQLITE_BUSY`, "database is locked") counts as a place taken; any other failure to create the places folder or to open or lock a place fails the run with `runner-failed` (FR-011).
- **Rationale**: The operating system holds the lock for the process and drops it when the process dies, so a dead command frees its place with nobody's action (spec US6-5). A prototype in the scratch folder on 2026-12-05 showed it on macOS: a second process got "database is locked" while the first held the lock, and got the place once the first was killed with `kill -9`. It needs no dependency. It is a Bun-only API; `docs/architecture/decisions.md` keeps portable libraries where a Bun-only API brings no measured gain, and here the gain is an OS lock that Node's standard library does not offer.
- **Alternatives**: A lock file with a process id (a dead process leaves a stale file, and two commands can reclaim it at once); a listening Unix socket per place (the same reclaim race); a lock shared through PostgreSQL (the first Runner has no database).
- **Taken during the wait**: once a command holds a place, the use case checks again that the run folder and the container name are free, since another command may have taken either while it waited; a taken one starts nothing and exits 2, as before the wait (FR-006).
- **Found while building it (T021)**: Bun closes a `Database` object it garbage-collects, which drops the lock while the run still needs the place. The adapter keeps every held lock reachable from a module-level set until it is released; the integration contract test proves a lock held by another process blocks a place until that process is killed.

## R6. The test models and their credentials

- **Decision**: Every test that runs a session uses the cheapest capable model of each of two providers, such as a small Anthropic model as the main and first child's model and a small OpenAI-compatible model as the second child's. The proof picks the exact model ids and pins them in the test workspace's agents and the tests' requests. The credentials are the file, or the folder, that `RUNNER_TEST_AI_CREDENTIALS` names, in the format the proof decides (PoC-05); the tests pass it as the configuration's `credentialsFile`. A test that needs it fails with a message naming the variable when it is unset or the path does not exist.
- **Rationale**: Alan's answer to Q1. Two providers prove reading several providers' credentials and two models in parallel.
- **Alternatives**: A scripted provider (refused by Alan); a local model (no credential path to prove).

## R7. Few paid requests, structural assertions

- **Decision**: The integration and end-to-end tests run about 17 containers and 24 sessions per full check, sharing runs where one run proves several things, and assert only structure: outcome, diagnostic, exit code, sessions seen and their parents, usage present or `null`, files with their hashes, fields, events and what is left on disk and in Docker. Each session's instructions tell it to run one script from the test workspace, so the files and fields it produces are known in advance and the model's only job is to call one tool. The end-to-end suite and the AgentSession integration contract print every run's assistant steps and tokens, read from the evidence, through `test/integration/paid-requests.ts`, so the count of SC-015 is visible, and fail when the counted total passes the ceiling.
- **Expected requests per full check** (one request is one call to a provider):

  | Run | What it proves | Sessions | Requests |
  | --- | -------------- | -------- | -------- |
  | Simple run with `--keep` | US2 happy path, fields, `--keep`, the access probe of PoC-04 | 1 | 3 |
  | Subagents | US3, two models in parallel, evidence and usage of three sessions | 3 | 7 |
  | Timeout with two running children | US5-1 and US5-2 | 3 | 4 |
  | Termination signal with two running children | US5-3 | 3 | 4 |
  | Output with a link | `output-invalid` | 1 | 2 |
  | Memory limit | `out-of-memory` | 1 | 2 |
  | Permission request | FR-023 | 1 | 3 |
  | Container killed mid-run | `container-failed` | 1 | 1 |
  | Three runs with a limit of two | US6 | 3 | 6 |
  | AgentSession contract on OpenCode | create, send, read, children, stop, a permission request and a question refused | 7 | 14 |
  | **Total** | | **24** | **about 46** |

  The plan's ceiling is 60 requests per full check, an estimate: the suites count the assistant steps they can read from the evidence of the end-to-end runs and the AgentSession contract runs, and report a run whose evidence is lost, such as the memory run, as uncounted, never as zero. A change that needs more updates this table. The proof itself, `poc.proof.ts`, runs only through `bun run runner:poc`, never in the full check, with about 160 requests, most of them PoC-07's 20 repetitions of the subagent run.
- **Cost estimate**: OpenCode sends its system prompt and tool definitions with each request, roughly 10 000 to 20 000 input tokens, and these runs answer with a few hundred output tokens. At the 2026 list prices of small models, between US$0.25 and US$1 per million input tokens and US$2 to US$5 per million output tokens, about 46 requests cost roughly US$0.20 to US$1.00 per full check, and the proof US$1 to US$4 once. Prompt caching lowers it. The proof's report records the real tokens, from the evidence, and corrects this estimate.
- **Rationale**: Alan's answer to Q1 asks for a small, stated number and assertions that do not depend on model text.
- **Alternatives**: Retrying a failed paid test (hides real failures, refused); one run per acceptance scenario (several times the requests for no more evidence).

## R8. Validation with Zod in the domain

- **Decision**: The step request and the configuration are Zod 4 schemas in `src/domain/`, `strictObject` so unknown keys are refused, with the safe-name, path and hash rules of FR-004. `zod` 4.6.7, the version `packages/contracts` uses, becomes a dependency of `apps/runner`.
- **Rationale**: Zod is already the repository's validation library and is in the domain's pure allowlist; validation is a domain decision (page: "What the domain decides").
- **Alternatives**: Hand-written checks (more code, same result).

## R9. Cancellation and time reach the use case as data

- **Decision**: `src/main.ts` turns SIGINT and SIGTERM into a cancellation record, `{ requested: () => boolean; wait: Promise<void> }`, passed to the use case with the configuration; the use case checks it between steps and races it against waits. The Clock port has `now()` and `sleep(ms)`, so the use case never uses timers, and the fake clock moves time in tests.
- **Rationale**: `docs/architecture/code.md` keeps the process, timers and the clock out of `src/app/`. Cancellation is not one of the page's eight ports; it is an input of the run, like the request.
- **Alternatives**: A ninth port for signals (the page lists eight ports and nothing needs a fake beyond a plain record).

## R10. The evidence document

- **Decision**: One JSON document, stored by its hash: `{ "runId", "attempt", "sessions": [ { "id", "parentId", "agent", "model", "messages", "usage" } ], "unreadable": [ "<session id>" ] }`, where `messages` is what OpenCode returned for the session, tool calls included, and `usage` holds the session's input and output tokens or `null`. The domain builds it from what the adapter read and sums usage (FR-026).
- **Rationale**: Keeping OpenCode's messages as returned keeps the evidence complete without the Runner choosing what matters.
- **Alternatives**: One document per session (the page names one evidence hash).

## R11. The run events

- **Decision**: One JSON object per line on standard output: `{ "id", "time", "runId", "attempt", "type", ...details }`, with types `run.validated`, `run.waiting-for-place`, `run.place-taken`, `run.prepared`, `run.container-started`, `run.instructions-sent`, `run.permission-refused`, `run.stopping`, `run.evidence-stored`, `run.container-removed`, `run.output-collected`, `run.kept` (with the folder's path) and `run.finished` (with outcome and diagnostic). Invalid requests print their problem on standard error and no event.
- **Rationale**: FR-037; later these become facts, so they are already typed and carry the run id and attempt.

## R12. Where each test lives

- **Decision**: Fast tests in `apps/runner/test/` cover the domain, the use case with the fakes and each fake's contract suite. `apps/runner/test/integration/` holds each port's contract suite on its real adapter, the proof's test (R1) and the end-to-end tests, which start `src/main.ts` as a process and import no adapter.
- **Rationale**: The end-to-end tests check the composition of real adapters in `src/main.ts` and need Docker, the image and the credentials, so they run only in the full check (`test` runs `integration` folders, `test:fast` skips them).
- **Alternatives**: A separate end-to-end folder outside the workspace (no script runs it, and the integration rule already separates infrastructure).

## After the proof of concept

The proof (`poc-report.md`, approved under T015) settled what R3, R4 and R6 left to it, and it overrides them where they differ:

- **R3**: the adapter uses OpenCode 2.4.5's V2 routes with Basic authentication and a random password per run (report, decisions 2, 5, 6 and 9).
- **R4**: the end signal is the report's decision 2. Background subagents make the main session go idle while children work, so the signal also reads subagent jobs and inboxes.
- **R6**: the test models are OpenRouter's (`anthropic/claude-haiku-5.5` for main sessions, `openai/gpt-4.1-nano` for `child-b`) and `claude-agent/haiku` through Claude Code with a token supplied by the maintainer. The credentials are a folder with one file per provider.
- **R7**: one orchestrated run makes 9 requests (7 OpenRouter and 2 Claude Code) and costs about US$0.0012; the table's estimate of about 40 requests per full check stands, at about US$0.01.
