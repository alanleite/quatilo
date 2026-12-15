# Research: The Runner on PostgreSQL

Each decision names what was chosen, why, and what else was weighed. Evidence gathered on 2026-12-07 on the maintainer's Mac (Colima, arm64) and on a Linux server on the local network (Ubuntu, x86_64, Docker 29.10.1), with no model call.

## R1. The work queue: a package, two tables, row locks

- **Decision**: `packages/work-queue` owns `quatilo.work_items` and `quatilo.work_attempts` (data-model.md). A claim selects the oldest claimable row of the asked types with `for update skip locked`, so concurrent claims never wait on or share an item; renewing and finishing lock the item's row with `for update`. Every transition is decided by a pure function of the package's domain, given the locked row, the database's time, the attempt limit and the outcome; the adapter only locks, reads and writes. Lease times use the database's `clock_timestamp()`, read in the same statement that locks the row, so Runners on any machine agree. Enqueueing inserts rows whose statement trigger runs `pg_notify('quatilo_work', '')`, delivered on commit.
- **Rationale**: Q4 put the queue in a shared package because Studio and the Orchestrator enqueue. Row locks with `skip locked` are PostgreSQL's standard queue pattern and need no advisory lock, so spec 002's T048 stays open (Q21). Keeping the decisions in the domain lets the fake and the adapter share them and the contract suite test both.
- **Alternatives**: one table with the attempts as jsonb (no per-attempt row to lock or index; harder to read); an advisory lock per type (serializes claims and reopens T048); the queue inside `apps/runner` (Studio and the Orchestrator would import an app, which `docs/architecture/code.md` forbids).

## R2. `session.run` changes in place, with a list of owners

- **Decision**: Every event type declares `owners`, a non-empty list, instead of `owner`; the envelope's `producer` must be one of them. `plan.approved` lists `["studio"]`; `session.run` lists `["studio", "orchestrator"]`. `session.run` version 1's payload is replaced by the step request without `runId` and `attempt`, rather than adding version 2.
- **Rationale**: Q1 chose one type with two owners. A list everywhere is one rule instead of two shapes. Version 1 changes in place because no converter from `{ instructions }` to a step request can exist (it has no skill, model or limits), nothing has ever produced it, and until the first release the schema and its data are disposable (docs/architecture/decisions.md). `contracts:check` sees the exported schema change and the file is regenerated in the same commit.
- **Alternatives**: version 2 with a converter that throws (a converter that cannot convert breaks the registry's promise); `owner: Producer | Producer[]` (two shapes for every reader of the registry). **This decision needs the maintainer**: communication.md's "Versions" rule says any incompatible change is a new version; the plan applies the pre-release exception above and records it in the PR.

## R3. The payload is checked twice

- **Decision**: The `session.run` payload is a strict object without refinements, as `VersionDefinition` requires of event payloads so the exported JSON Schema states exactly what is checked: types, safe names, hash and model patterns. The Runner builds the step request from the claimed item and validates it with the full `stepRequestSchema`, which keeps its refinements (letter-case path conflicts, repeated artifact names), plus its own checks (timeout ceiling, skill in the workspace). A request the Runner refuses fails the attempt with `request-invalid` (FR-024). An item whose stored payload the contracts refuse on read, such as an unknown version, is handled the same way, with the refusal as the problem.
- **Rationale**: Event payloads must export as JSON Schema; the Runner's checks already exist and stay in one place.
- **Alternatives**: refinements in the payload (breaks the export rule); stopping the Runner on an unknown version as a fact reader would (one bad item would block every item behind it).

## R4. The Runner's facts

- **Decision**: Fourteen run event types become Runner-owned fact types, version 1, one per event the queue Runner can emit, with the same details as the standard output line (data-model.md): the twelve of spec 004 except `run.kept`, which only `run-step --keep` emits, plus `run.refused` and `run.folder-left`; `run.stopping` gains the reason `lease-lost`. One more type, `run.attempt-ended`, is written in the queue's own transaction whenever an attempt ends, holding the result, how the item continues, and, when the item ended, every attempt's ending. They are defined in `packages/contracts/src/domain/types/run-events.ts` with one helper, so fifteen definitions stay short; each exports its JSON Schema.
- **Rationale**: Q6 asked for every event; Q5 and FR-015 need one fact per item end written with the change. `run.finished` stays a best-effort run event so standard output and facts carry the same events; `run.attempt-ended` is the required one, and the requester reads only it.
- **Alternatives**: one generic `run.event` type (breaks the naming rule of communication.md); making `run.finished` the required fact (the local adapter would then need a transaction it does not have, and the two modes would differ).

## R5. The WorkSource port: next, renew, finish

- **Decision**: `WorkSource` becomes `{ next, renew, finish }`. `next(cancel)` waits for and returns a claim, `{ raw, lease }`, where `raw` is the step request as parsed JSON (`run-step`: the file's content; the queue: `{ runId: item.id, attempt, ...payload }`); `renew(claim)` answers `renewed` with the new lease end, `refused` or `failed`; `finish(claim, result)` answers `written`, `already` (with the first ending), `refused` (with a reason) or `failed`. The local adapter reads `--step` once, always renews, and writes `--out` (an existing file is `refused`). The PostgreSQL adapter, bound to one database connection pool, claims with `claimWork` and writes `run.attempt-ended` facts for the expired attempts the claim ended in the same transaction, then waits on `LISTEN quatilo_work` with a poll every `pollSeconds`; `finish` runs `finishWork` and `writeFacts` in one transaction, locking the item before the fact write lock (FR-013), and retries a lost connection with the same attempt until the lease it last saw ends (FR-009 makes the retry safe).
- **Rationale**: The page's WorkSource "gives the next step request and takes its result"; renewing is the third thing the queue needs, and the local adapter's trivial answers keep `run-step` on the same use case.
- **Alternatives**: a second port for the queue next to the old WorkSource (two ports for one role, and `run-step` and the queue would diverge); retrying `finish` in the use case (it would need the lease end, which only the adapter sees).

## R6. Keeping the lease

- **Decision**: The serve use case runs a keeper beside each run: every `renewSeconds` it renews; a failed renewal is retried every `pollSeconds`. Each successful claim or renewal returns the time left on the lease as the database measured it; the keeper adds it to its own clock's reading taken just before that claim or renewal statement ran (not when `next` started waiting), which gives a local deadline that clock skew between the machines cannot move later. A pure function decides from that deadline, the Runner's clock and `renewSeconds` whether the lease is still safe; when a renewal is refused, or the Runner's clock passes the deadline minus `renewSeconds` without a successful renewal, the keeper cancels the run with the reason `lease-lost` (FR-023). The configuration requires twice `renewSeconds` below `leaseSeconds`, so a healthy run renews before its safety margin starts. The run then stops as on a cancel, emits `run.stopping` with `lease-lost`, and its conclusion does not call `finish`; a later claim records the attempt as `lease-expired`. The keeper stops after `finish` answers.
- **Rationale**: Stopping a margin before the lease ends keeps a new attempt from overlapping the old container; measuring the lease from the database's answer, not by comparing clocks, keeps skew between the machines out of it; a late result would be refused anyway (CI-002).
- **Alternatives**: stopping only when a renewal is refused (a Runner cut off from PostgreSQL would run on after its lease ended).

## R7. Runs at the same time in the serve process

- **Decision**: The serve process claims only while it runs fewer than `runsAtOnce` runs (FR-020), counting in the process. Each run still takes its place in the runs folder as `run-step` does, which is free at once when one Runner configuration uses the folder, as the docs will require (T062, Q18).
- **Rationale**: The smallest change that keeps claimed items from waiting for a place, with no new mechanism.
- **Alternatives**: taking the folder place before claiming (moves the place out of `runStep` and changes its contract for `run-step` too).

## R8. The official image, by digest, as the engineer's user

- **Decision**: `apps/runner/image/` is deleted. `runner:image` runs `docker pull ghcr.io/anomalyco/opencode@sha256:43f16071bfdb76c734c30d9b93d56cbfd6702846f821ac28ada5d2dc386ba15a`, and the configuration's `image` must be a reference with `@sha256:` (FR-026). The container spec adds `--user <uid>:<gid>`, from the Runner process's ids, passed to the domain as data; sets `HOME=/tmp/home`; and keeps only `/tmp` as tmpfs.
- **Evidence**:
  - The digest is an OCI index with `linux/amd64` and `linux/arm64` manifests (`docker buildx imagetools inspect`), so the same reference works on the Mac and on the Linux server.
  - On the Mac it is present by digest; its entrypoint is `opencode`, it sets no user, home or XDG variable, and `node` and `claude` are absent. `docker run --pull never` by the digest reference works.
  - `entrypoint.sh` ended in `exec opencode "$@"`, so the spec's command (`serve --hostname 0.0.0.0 --port 4096`) passes unchanged to the image's entrypoint; with `--user 501:20`, `--read-only` and the password set, the server listened and answered 200 with basic auth.
  - As a non-root user with `HOME=/`, OpenCode fails to create `/.local/share/opencode/log` on the read-only root. With `HOME=/tmp/home`, `--version` and `serve` work for 501:20 and 1000:1000; `opencode debug paths` shows data, cache, config and state all under `HOME`.
  - The old `/root` tmpfs is root-owned and mode 700, useless to another user, so it goes.
- **Rationale**: Q14 and Q15. Docker resolves a digest reference only to that content, so pinning in the configuration closes T064 with no check at run start.
- **Alternatives**: a thin Dockerfile adding `USER` and `HOME` (an image to build and pin again, for two options `docker run` already has).

## R9. OpenCode Go and OpenRouter by API key

- **Decision**: The test workspace's `opencode.json` names both keys: `"opencode-go": { "options": { "apiKey": "{file:/run/secrets/ai-providers/opencode-go}" } }` next to the existing `openrouter` entry. The OpenCode Go model is `opencode-go/glm-5.3-flash` (US$0.15 / 0.50 per million tokens). `opencode-go/hy4-flash` (US$0.07 / 0.281) was tried first on 2026-12-07: as the main session of the orchestrated run, it started the two subagents in two separate steps, so the parallel barrier was never met. `glm-5.3-flash` started both in one step and every barrier was met, so it replaced `hy4-flash` as this decision allowed. Child agent A moves from `claude-agent/haiku` to the OpenCode Go model; child B and the main model stay on OpenRouter.
- **Evidence**: OpenCode 2.4.5 lists 31 `opencode-go/*` models offline from its bundled catalog; the `options.apiKey` form above is converted by 2.4.5 to its newer `providers…settings.apiKey`. A `{file:}` naming a missing file still lists the models, so only a real call proves the key is read: the end-to-end key test (FR-028) runs one OpenCode Go session with the key and one without.
- **Cost**: OpenCode Go is a subscription (US$10 a month) with shared 5-hour, weekly and monthly allowances; OpenRouter is billed per request. The tests call small models only.
- **Alternatives**: `OPENCODE_API_KEY` in the container's environment (the credentials would pass through the Runner's process and Docker's command line, which the page forbids).

## R10. The Linux proof

- **Decision**: A new integration test, `apps/runner/test/integration/run-as-user.test.ts`, starts the real container with the Containers adapter and the Runner's spec as the current user, writes nested files under `/run/output/files` through `docker exec` (which runs as the container's user), reads a credentials file of mode 600 owned by the current user, stops the container, and deletes the run folder with the RunFolders adapter, expecting no leftover. It makes no model call and needs a dummy key only. It runs in the full check on macOS, and once on the Linux server, with the output recorded in `linux-proof.md` in the feature folder (SC-008).
- **Needs the maintainer**: the Linux server has Docker but no Bun. Running the test there needs Bun 1.4.5 installed for the maintainer's user (in `~/.bun`, no sudo) and the image pulled by digest. The fallback, if Alan prefers nothing installed, is to print the exact `docker run` arguments the adapter builds (a pure function) for uid 1000 and replay them on the Linux server over SSH with the same `docker exec` and `rm` steps, which proves the options but not the adapter's code path.
- **Alternatives**: a paid session on the Linux server (needs copying the API keys to another machine); a Linux job in the full check (out of scope).

## R11. Content in PostgreSQL

- **Decision**: `quatilo.contents(hash, bytes, size)` in `apps/runner/sql/schema.sql`; `write` hashes the bytes and inserts with `on conflict (hash) do nothing`; `read` selects and checks the hash. The adapter passes the same ContentStore contract suite as the folder store and the fake; the suite gains a case for stored bytes that do not match their hash, which the PostgreSQL test plants with a direct update and the folder test with a file write.
- **Rationale**: Q4; one statement per write means no partial content under a hash.
- **Alternatives**: large objects (`lo_*`), which PostgreSQL does not clean up when rows go and which the S3 work will replace anyway.

## R12. The serve process

- **Decision**: `runner serve --config <config.json> --workspace <folder>`, with `DATABASE_URL` from the environment. Before claiming it validates the configuration, the workspace (a folder, no comma, `.opencode/.gitignore`) and the database URL, exiting 2 on any problem. It connects with one postgres.js pool; while PostgreSQL is unreachable it retries every `pollSeconds`, doubling up to 30 seconds, and writes each failure to standard error. SIGINT and SIGTERM stop claiming and cancel the runs; each ends `interrupted` and its attempt is finished as failed, so its item goes back to the queue; the process exits 0 when every run has concluded. A defect in the loop exits 1 with the reason on standard error.
- **Rationale**: Q12, FR-020 to FR-022.
- **Alternatives**: exiting when PostgreSQL is unreachable at start (a Runner started before its database would need a supervisor).

## R13. The review findings and the dead code

- **Decision**: Each finding gets a fast test that fails on today's code, then the fix:
  1. `runStep` rethrows a defect after cleaning up (`apps/runner/src/app/run-step.ts:188-193`), and `main.ts` has no catch, so Bun exits 1 with no result. Fix: the catch concludes the run as `runner-failed` and writes the result; `main.ts` catches anything left, writes the reason to standard error and exits 3. Test: a fake port that throws in the middle of a run.
  2. A comma in `--workspace` is refused only by the container spec (`container-spec.ts:61-89`), after the run started, giving `container-failed`. Fix: `main.ts` refuses it with exit code 2, as `config.ts` already does for its folders; the spec's comma checks go, and a spec refusal becomes a defect.
  3. `run-step.e2e.test.ts:595-602` asserts usage only `if (usage !== null)`. Fix: assert it is not null and equals the evidence's.
  4. Untested failure paths: a container that disappears while the Runner waits for it (`run-step.ts:365-366`, expected `container-failed`) and a result file created by someone else during the run (`run-step.ts:769`, expected exit code 3). Each gets a `runStep` test with the fakes.
  5. Dead code: `neverCancelled`, the `safeNamePattern` re-export and `isSafeName` of `names.ts`, `EventType`, the `diagnostics` alias of `outcome.ts`, the unread `exitCode` of an exited `ContainerState`, the unreachable `end: "cancelled"` and `removal` branches of `outcome.ts`, exports used only in their own file, and everything of `fields` and `claude-agent` (`connectClaudeAgent` in `opencode-session.ts`, the image's entrypoint).
- **Also**: `test/integration/poc.proof.ts` and the `runner:poc` script are deleted: the proof drove the `claude-agent` provider (FR-027), its report stays as history, and the end-to-end tests now cover what it proved. **Decision beyond the answers, for the maintainer to confirm.**

## R14. Paid requests per full check

- **Decision**: The ceiling stays 60 (FR-036). The run-step subagent run moves into the queue end-to-end test, which uses an OpenCode Go child and an OpenRouter child; the rest of spec 004's table is unchanged except that child A's requests move from Claude Code to OpenCode Go. Tests that end without `succeeded` on the queue set `attemptLimit: 1`, except the image-missing test, which makes no model call.

  | Run | Requests |
  | --- | -------- |
  | run-step: simple, timeout, termination, link, memory, permission, killed, three with a limit of two | 25 |
  | AgentSession contract on OpenCode, with OpenCode Go in place of Claude Code | 14 |
  | Queue: orchestrated run, OpenCode Go main and child A, OpenRouter child B | 7 |
  | Queue: the same skill without the `opencode-go` key, `attemptLimit: 1` | 0 to 1 |
  | Queue: termination signal while the session waits | 2 |
  | Queue: image missing, three attempts | 0 |
  | run-step: the fallback run of spec 018, a refused call then the fallback's answers | 3 |
  | **Total** | **about 52** |

- **Rationale**: Q16; retries of paid failures would multiply the count, so tests bound them.
- **Alternatives**: keeping the run-step subagent run too (about 56, too close to the ceiling).
