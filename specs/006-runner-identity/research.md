# Research: Runner identity and cleanup at start

Each decision names what was chosen, why, and what else was weighed. Evidence gathered on 2026-12-07 on the maintainer's Mac (Colima), with no model call.

## R1. The identity: a name and an instance

- **Decision**: `RunnerIdentity = { name, instance }`. The name comes from the optional configuration field `name`; when absent, `main.ts` reads the machine's hostname and a pure function, `runnerName`, takes its first label before the first dot, lowercased (`Runner-B.local` → `runner-b`, `build.localdomain` → `build`). The name must match `^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`; a configured name that does not, or a hostname that gives none, refuses the configuration with exit code 2. The instance is a new UUID from the `Ids` port, taken once when the process starts.
- **Rationale**: Q1 and Q2. The pattern is a DNS label, safe in Docker labels, file names and fact ids. The hostname is read in the composition point because the domain cannot reach the process.
- **Alternatives**: the full hostname (dots and case vary between machines); a required name (the hostname is a good default on a Runner machine).

## R2. One name per machine: a lock file for the process's life

- **Decision**: A new port, `NameLocks`, with `hold(name) → "held" | "taken" | "failed"`. Its adapter holds an exclusive SQLite transaction on `/tmp/quatilo-runner-<name>.lock`, the technique the run folders already use for places (`disk-run-folders.ts`): the operating system drops the lock when the process dies, so a killed Runner never blocks its own restart. The folder is fixed, `/tmp` on macOS and Linux alike, never the per-user or per-environment temporary folder (`TMPDIR`), so every process of the machine that shares its Docker meets the same file. A lock file that is a link, or that the process's user does not own, is `failed`, never followed. `runner serve` holds it, right after validating its configuration and before waiting for PostgreSQL, cleaning or claiming; `taken` exits 2, `failed` exits 2 with the reason. `run-step` does not take it. The adapter takes the folder as a parameter, so its contract tests use their own.
- **Rationale**: Q2 refuses a second `serve` with the same name on the same machine, and cleanup is safe only if that holds for every process sharing the machine's Docker (CI-001). The lock lives outside the runs folder so two configurations with the same name and different runs folders are refused too. A lock the operating system releases needs no sign of life.
- **Known limit**: Another local user can create `/tmp/quatilo-runner-<name>.lock` first; the Runner then refuses to start with exit 2 and the reason, which is safe and visible.
- **Alternatives**: the per-user temporary folder (two users, or two `TMPDIR` values, would both get the lock and could remove each other's containers); a lock in the runs folder (misses two runs folders with the same name); a row in PostgreSQL (needs a sign of life to free it after a crash, which is the Foundation's).

## R3. Who claimed an attempt: an opaque claimer in the queue

- **Decision**: `quatilo.work_attempts` gains `claimed_by text`, set by every claim and never changed after. `claimWork` takes `claimer: string`, non-empty, and the queue returns the claimer of each ended attempt in `ExpiredAttempt` and `AttemptEnd`. The queue never parses it. The Runner's claimer is `<name>/<instance>`; the Runner parses its own format back into `{ name, instance }` for its facts. The column is nullable only for attempts claimed before this change, such as on the staging database, which is never recreated without the maintainer; every new claim sets it.
- **Rationale**: FR-005 keeps the queue free of any component's meaning (packages/work-queue/AGENTS.md). A name cannot contain `/`, and an instance is a UUID, so the format parses without ambiguity.
- **Alternatives**: two columns, name and instance (the queue would know what a Runner is); jsonb (types and comparisons in the fake grow for no gain).

## R4. The identity in the facts

- **Decision**: Every Runner fact's actor becomes `{ kind: "component", id: "runner/<name>" }`, the name of the Runner that records it; the producer stays `runner`. `run.attempt-ended` gains an optional `holder: { name, instance }`, the Runner that held the ended attempt, and each entry of its `attempts` list gains an optional `holder` too. Both are optional in the schema, a compatible change (communication.md, Versions), so version 1 stays and the staging database's earlier facts still validate. The Runner always writes them when the queue knows the claimer.
- **Rationale**: Q3 and Q4. A lease-expired attempt is recorded by the Runner that claims next, so the actor and the holder differ there and both are needed.
- **Alternatives**: required fields in a version 2 with a converter (no converter could invent a holder for old facts); the instance in the actor id (an id that changes at every restart is useless for grouping).

## R5. Labels and markers: what cleanup may remove

- **Decision**: Every run container carries `quatilo.runner=<name>`, `quatilo.runner.instance=<instance>`, `quatilo.runner.command=serve|run-step` and `quatilo.run=<runId>-<attempt>`. Every run folder gets a file `runner.json` at its root, `{ name, instance, command }`, written right after the folder is created and before anything else; the folder's root is not mounted in the container, so the session never sees it. At start, after taking the name lock, `serve` removes:
  - every container labelled `quatilo.runner=<name>` and `quatilo.runner.command=serve`, proving each gone by its name, as at the end of a run;
  - every folder under its runs folder whose `runner.json` names its name and the command `serve`.
- **Rationale**: Holding the name lock proves no other `serve` of that name is alive on the machine, so whatever a `serve` of that name started is a leftover. A `run-step` of the same configuration may be running, so its containers and folders are never touched (FR-010); `run-step` cleans its own runs at its end, as today. Containers from before this change have no command label, and folders from before have no `runner.json`, so neither is removed (Q8). Docker combines several `--filter label=` options with AND: on 2026-12-07, a container labelled `a=x` and `b=serve` was listed by `--filter label=a=x --filter label=b=serve` and not by `--filter label=a=x --filter label=b=other`.
- **Known limit**: A `serve` killed between creating a run folder and writing `runner.json` leaves an empty folder without the file, which cleanup does not remove, since nothing says whose it is; the window is one file write, the folder holds no content, and the docs tell the operator to remove it by hand.
- **Alternatives**: matching on the name only (would remove a live `run-step` container of the same configuration); a lock per run or per instance to prove liveness (more moving parts for the same guarantee, given the name lock).

## R6. Where cleanup runs

- **Decision**: A use case, `cleanUp`, in `apps/runner/src/app/clean-up.ts`, called by `runner serve` after the name lock and before waiting for PostgreSQL, so leftovers are removed even while the database is down. It lists leftovers through the `Containers` and `RunFolders` ports, removes each, proves each container gone, and reports every removal and failure on standard error only (Q6). A failure never stops the Runner (FR-011): a listing that fails, of containers or of folders, is reported and the other listing still runs; a folder whose container could not be listed, removed or proven gone is kept and reported, since that container may still write in it. It never touches the queue (Q5). At start, `serve` also reports its name and instance on standard error, so an operator can match a process to its attempts.
- **Rationale**: The decisions (which labels, which marker) are pure functions of the domain; the use case only performs them through ports, so it is tested with fakes.
- **Alternatives**: cleanup inside `serve` after the database is up (a leftover keeps its CPU, memory and mounted credentials while PostgreSQL is down).

## R7. Ports that change

- **Decision**:
  - `Containers.listLabelled(labels)`: names of every container, running or not, carrying all these labels.
  - `RunFolders.leftovers()`: names of the run folders under the runs folder whose `runner.json` names the name and command of the owner the adapter was created with, other than those this process created; `RunFolders.removeLeftover(name)`: deletes one such folder, refusing a folder this process created. `createDiskRunFolders` takes the process's owner (identity and command) and writes `runner.json` in every folder it creates.
  - `NameLocks.hold(name)` (R2), new.
  - The queue's `WorkStore` is unchanged in shape: the attempt rows it saves and reads carry `claimedBy`.
- **Rationale**: Each is the smallest addition the use cases need; each has its fake, contract suite and both contract tests (docs/architecture/code.md).

## R8. Tests never collide on one machine

- **Decision**: Every integration and end-to-end test that starts `serve`, `run-step` or a container names its Runner `test-<pid>-<n>`, unique per test process, and the leak checks in `setup.ts` and the end-to-end files filter by the label `quatilo.runner` with that name instead of removing every Runner container on the machine.
- **Rationale**: FR-015. Today `integrationFile`'s `afterAll` removes every container labelled `quatilo.runner=1`, which would also remove another worktree's test containers.

## R9. Proofs requested by the lead

- **Two Runners, one queue** (SC-001, SC-002), at two levels:
  - Processes: `serve.e2e.test.ts` starts two `serve` processes named after the test, one `-a` and one `-b`, on one queue, and enqueues 20 items whose skill is missing from the workspace, so each attempt fails with `request-invalid` before any container or model call. Every attempt's `claimed_by` names one of the two processes by name and instance, which each process reports on standard error at start, and every Runner fact of that attempt has the actor `runner/<that name>`. This proves `main.ts` passes the identity to the claim, the run events and the attempt facts.
  - Adapters: `apps/runner/test/integration/two-runners.test.ts` builds two PostgreSQL work sources with different Runner names on the development database and drives the endings that processes cannot reach cheaply: a success, a lease that runs out and is ended by the other Runner, and an item given up across both; each `run.attempt-ended` fact's actor, holder and `attempts` list must match who claimed. No Docker, no model call.
- **Cleanup never touches another Runner's container** (SC-003): `apps/runner/test/integration/clean-up.test.ts` starts real containers with the Docker adapter, labelled as `serve` of the test's name, as `serve` of another name, as `run-step` of the test's name and with the old `quatilo.runner=1` label, and run folders with each marker; runs `cleanUp` with the real adapters; checks that only the first container and its folder are gone. `serve.e2e.test.ts` adds the SIGKILL case: a `serve` killed right after `run.container-started`, then restarted with the same name, removes the container and folder before its first claim; and a second `serve` with the same name exits 2. Its configuration names an empty credentials folder, so even if the instructions are sent before the kill lands, no provider accepts a request and nothing is paid, whatever the timing.
