# Research: The Studio, first delivery

Each entry records a decision, its reason and what else was considered. Prototypes ran on 2026-12-08 against the development PostgreSQL, in a throwaway database that was dropped afterwards.

## R1. One aggregate, decisions that return changes

- **Decision**: The artifact is the aggregate: every flow run on it, each with its copy of the flow, its steps, versions with their fields and files, inputs, comments, reactions and rounds, since a round reads the finished steps of every flow run of its artifact. A use case loads it with the artifact's row locked (`for update`), calls one pure decision, and applies what it returns in the same transaction: a list of changes (insert a version, set a step's state, upsert an input…), the facts to write and the work to enqueue. A read takes the row `for share`, so its several queries see one state of the artifact.
- **Rationale**: The page asks for one reaction at a time per step and a rule counted "deterministically, from what it recorded"; locking the artifact serializes every write on it, and the decision sees a consistent state. Changes as data keep the domain pure and make the fake store trivial.
- **Alternatives**: Fine-grained store functions per operation (more SQL paths, the decision split between SQL and code); optimistic concurrency with a version column (retries in every use case).

## R2. HTTP with Bun's server, routes in the domain

- **Decision**: `src/main.ts` serves HTTP with `Bun.serve` on `127.0.0.1`. It turns each request into `{ method, path, token, body }` and calls the use case `handleRequest`, which matches the route with the pure `api.ts`, validates the body with Zod and calls the operation's use case; the answer is `{ status, body }` or a file. The updates stream is a `ReadableStream` in `main.ts` that polls the artifact's revision through the use case `readRevision` (R6).
- **Rationale**: No framework is needed for twelve routes; every rule of the API is tested through `handleRequest` with the fakes, without a socket. `Bun.serve` takes standard `Request` and `Response`, so leaving Bun means only replacing `main.ts`'s server.
- **Alternatives**: `node:http` (lower level for the same result); a router library (a dependency for twelve routes).

## R3. YAML with js-yaml

- **Decision**: The Workspace adapter parses YAML with `js-yaml` 5.5.0 (MIT), already in the repository as a development dependency, now a dependency of `apps/studio`. It returns parsed documents; the domain validates them.
- **Rationale**: Decisions.md prefers portable libraries where a Bun-only API brings no measured gain; `Bun.YAML` brings none here.

## R4. Passwords with `Bun.password`

- **Decision**: The local-accounts adapter hashes with `Bun.password.hash(password, { algorithm: "argon2id" })` and verifies with `Bun.password.verify`. Signing in with an unknown username verifies against a fixed dummy hash, so both answers take about the same time.
- **Rationale**: A memory-hard hash with no native dependency to build: the portable alternatives (`argon2`, `bcrypt`) are native modules. The prototype hashed and verified (`$argon2id$v=19$m=65536,t=2,p=1`). This is the measured gain decisions.md asks for; the use is confined to one adapter.
- **Alternatives**: `node:crypto` scrypt (portable, but its parameters are ours to get right).

## R5. Contract changes

- **Decision**: Seven fact types owned by Studio, version 1: `flow-run.started` (envelope: artifact, flow run; payload: flow id, name and version), `version.recorded` (artifact, artifact version, flow run; payload: step, number, round or null, fields count, files count), `version.approved` and `version.revision-requested` (artifact, artifact version, flow run; actor a person; payload: step, number, roles, counts and the person's snapshot), `round.failed` (artifact, flow run; payload: step, round, attempts, problems), `step.finished` (artifact, artifact version, flow run; payload: step, number), `flow-run.finished` (artifact, flow run; payload: flow id). The artifact version is `<flow run id>/<step id>/<number>`. `plan.approved` is removed; the fact log's check is renamed `version_approved_by_person`. `session.run`'s `artifacts` and the step request's `artifacts` become `versions`, in place, since contracts may change until the first release.
- **Rationale**: The page's fact table; one approval type for every step (the page, "Reactions and approvals").

## R6. The updates stream

- **Decision**: Every transaction that changes an artifact, its flow runs or anything under them increments `artifacts.revision`. The stream reads it every second and sends `event: changed` with empty data when it moved; a comment line every 15 seconds keeps the connection open.
- **Rationale**: It works with several Studio processes and with the fact reader's changes, needs no extra port, and is one indexed read per open stream per second, fine at Pilot scale.
- **Alternatives**: An in-process emitter (misses changes from another process); PostgreSQL `LISTEN` per artifact (more connections).

## R7. Three database users and row-level security

- **Decision**: `quatilo_owner` (no login) owns the schema and every table; `bun run db:recreate` connects as a superuser, creates the three roles when missing, sets the passwords of `quatilo_studio` and `quatilo_components` from `QUATILO_STUDIO_PASSWORD` and `QUATILO_COMPONENTS_PASSWORD` (default: the role's name, for the development database), creates the schema owned by `quatilo_owner` and applies every SQL file under `set local role quatilo_owner`. Each package's SQL grants what each user needs on its own tables. `quatilo.facts` enables row-level security with a read policy for both users, an insert policy for `quatilo_studio` and one for `quatilo_components` with `type <> 'version.approved'`; the check constraint refuses `version.approved` whose actor is not a person.
- **Rationale**: The prototype showed the components' user refused by the policy, Studio's user refused by the check with a component actor and accepted with a person, and that identity columns need no sequence grant. The owner and a superuser bypass row-level security, so no component connects as either.
- **Alternatives**: A trigger checking `current_user` (row-level security is the page's mechanism).

## R8. The content store as a package

- **Decision**: `packages/content-store` holds `sql/schema.sql` (moved from `apps/runner`), the port `ContentStore` (`read`, `write`, `missing`), its PostgreSQL adapter (moved, with `missing`), its fake and contract suite. The Runner composes the package's adapter for its own ContentStore port; Studio's `postgres-content.ts` adapter uses it for its read-only port.
- **Rationale**: Spec 005's clarification kept the content store in the Runner "until Studio needs to read content"; one owner of the table.

## R9. A per-item attempt limit

- **Decision**: `quatilo.work_items` gains `attempt_limit integer null`. `enqueueWork(store, tx, events, { attemptLimit })` stores it on every item of the call. Claim and finish decide with the item's limit when it has one, never above the taker's: `min(item, taker)`.
- **Rationale**: The page: "enqueues each one with the attempts the round has left as its limit". The queue still knows nothing of rounds.

## R10. A round's input versions

- **Decision**: Each version a round reads is named `r<ordinal>-<step>-<number>`, where the ordinal is the flow run's place on its artifact (1 for the first), so names stay unique and safe in one request. Step ids are safe names of at most 48 characters, so a name never passes 64. A version without files, such as a form's, is still listed in the input, not in `versions`, since there is nothing to mount.
- **Rationale**: The step request refuses a repeated version name, and two flow runs of one artifact may share a step id.

## R11. The CLI and its PostgreSQL

- **Decision**: `apps/cli` (`@quatilo/cli`), run with `bun run quatilo <command>`. `up` keeps a data folder (default `~/.quatilo`, or `--data`) with `state.json`: the generated passwords, the database port and the workspace. It runs a `postgres:17.6` container named after a hash of the data folder, with a volume of the same name, on `127.0.0.1:<port>`; waits until `pg_isready` answers; runs `bun scripts/db-recreate.ts --if-changed`, which recreates the schema only when the checksum of the SQL files differs from the schema's comment; writes the Runner's configuration; starts `bun apps/studio/src/main.ts serve` and `bun apps/runner/src/main.ts serve`, each with its own `DATABASE_URL`; and on SIGINT or SIGTERM stops both, then stops and removes the container, keeping the volume. `user add` reads `state.json` and runs `bun apps/studio/src/main.ts user-add`, passing standard input through.
- **Rationale**: Decisions.md: Docker is the only prerequisite and Compose is not used to run Quatilo. Spawning the other apps keeps the CLI from importing them. Running the repository's recreate script is how a Pilot run from the repository applies its SQL; the published binary will embed migrations (First release).

## R12. The example workspace and the end-to-end test

- **Decision**: `examples/workspace/` holds `catalog.yaml`, `teams/team.yaml`, `studio.yaml`, `flows/idea.yaml`, `flows/change.yaml`, `opencode.json` and `.opencode/` with the skills `shape-idea`, `reshape-idea`, `write-spec`, `revise-spec`, `write-plan`, `revise-plan` and a `.gitignore`. Its default model is `openrouter/anthropic/claude-haiku-5.5`, the model the Runner's tests already use. The end-to-end test copies it to a test folder under `.studio-test/`, starts `quatilo up` with a fresh data folder, a free Studio port and a free database port, adds an account, runs the flow through the API, and removes the container and its volume at the end. It counts paid requests from each round's evidence in the content store into the ledger, moved to `scripts/paid-requests.ts` so the Runner's suites and this one share one ceiling.
- **Rationale**: One test proves the whole path the maintainer wants to try. The ledger's move keeps one budget for the full check.

## R13. Fakes that share one transaction

- **Decision**: Studio's fakes of StudioStore, WorkRequests and Facts share one in-memory database (`src/testing/fake-database.ts`): its `transaction` runs one transaction at a time, works on a copy of the state, and keeps it only on commit. Each fake is created from that database. Their real adapters share one postgres.js transaction, the `Tx` of every port.
- **Rationale**: A use case writes the store, the facts and the work in one transaction; the fakes must roll back together to behave like the adapters.
