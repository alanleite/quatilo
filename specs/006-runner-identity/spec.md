# Feature Specification: Runner identity and cleanup at start

**Feature Directory**: `specs/006-runner-identity`

**Created**: 2026-12-07

**Status**: Implemented

**Input**: User description (translated from Portuguese): "Spec 006 of Quatilo: every attempt records which Runner (machine) took it, so the dashboard can show the machine's name. Alan (2026-12-07): 'we need this!'. What we learned on staging (two Runners on two machines, one queue in one machine's PostgreSQL): `work_attempts` does not record who claimed, the facts' actor is always `runner`, so who took each attempt came only from each machine's journal. Also found, and tied to identity: after a `kill -9` the Runner leaves its run container and run folder behind and does not clean them on restart; cleaning safely needs containers labelled with the Runner's identity so one Runner never removes another's on the same host. Scope to propose: a Runner identity (a stable, human-readable name from configuration, defaulting to the hostname, plus whatever makes it unique) recorded in each attempt at claim time and in the run facts' actor, visible in the result/facts; orphan cleanup on `serve` start, limited to that Runner's own containers and folders. Two more found on staging, listed as questions with a recommendation, not in scope unless Alan says so: a growing delay between attempts (3 attempts in about 50 ms today) and `--tmpfs /tmp:exec` so OpenCode's bundled ripgrep (glob) works in the container. PR #32 (request-invalid gives up at once) is open and touches the queue's finish path."

## Clarifications

### Session 2026-12-07

Answered by Alan through the lead of this work; he accepted the recommended option of every question.

- Q: How is the Runner's name formed and validated? → A: An optional `name` in the Runner's configuration; when absent, the hostname's first label, lowercased; only `a-z`, `0-9` and `-`, 1 to 63 characters; an invalid name exits with code 2.
- Q: Is a second `serve` with the same name refused only on the same machine, or also across machines? → A: Only on the same machine, with exit code 2; across machines the rule is documented and the instance tells processes apart, since refusing it needs the sign of life of the Foundation.
- Q: What is the actor's id in the Runner's facts? → A: `runner/<name>`; the instance stays in the payload of the fact that ends an attempt and in the queue.
- Q: Does the step result itself carry the Runner's identity? → A: No; only the facts (actor and the holder of the attempt) and the queue carry it, and the step result's contract does not change.
- Q: Does a restarted Runner end at once the attempts its earlier process still holds? → A: No; they end when their lease runs out, as in spec 005, and cleanup does not change the queue.
- Q: Does cleanup at start record a fact? → A: No; it reports on standard error only, and no fact type is added.
- Q: Do the page and communication.md gain the identity and cleanup in this pull request? → A: Yes, in this pull request, with these answers as the decision and the pages' text reviewed with the plan.
- Q: Are containers from Runners before this change, labelled `quatilo.runner=1` with no name, removed automatically? → A: No; they are removed by hand once on the staging machines.
- Q: Does this spec add a growing wait between attempts? → A: No; it gets its own pull request later.
- Q: Does this spec let the container's `/tmp` execute files, for OpenCode's bundled ripgrep? → A: No; it gets its own pull request later, with a test that the `glob` tool works.

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script. Quatilo development specs do not require production metrics.

The people in these stories are **engineers** and **platform operators** (docs/product/people.md): those who build Studio, the Orchestrator and a dashboard on the facts, and those who run Runners on machines. Every behavior in this spec belongs to the **Runner** (docs/product/components.md), except recording who claimed an attempt, which the shared work queue (`packages/work-queue`) stores for whoever claims; the queue belongs to no component and does not interpret the identity. The design every requirement implements is docs/architecture/runner.md, called "the page" below, with docs/architecture/communication.md for the queue and facts; the page does not describe a Runner identity yet, so the answers above become the page's text in the same pull request (FR-016).

Today, as read in the code on `main` (f5853d7): `quatilo.work_attempts` has no column for who claimed; every Runner fact has the actor `{ kind: "component", id: "runner" }`; each run container carries the labels `quatilo.runner=1` and `quatilo.run=<runId>-<attempt>`; and `serve` removes nothing at start. On staging, as the lead of this work reports, two Runners on two machines take from one queue, and which machine held each attempt could only be found by joining the database with each machine's journal.

### User Story 1 - Every attempt names the Runner that took it (Priority: P1)

An engineer building a dashboard on the facts, or an operator investigating a failed item, reads the facts of a work item and sees, for every attempt, which Runner claimed it, by a name a person recognizes, such as `runner-a` or `runner-b`, without reading any machine's journal.

**Why this priority**: It is what Alan asked for, and with two Runners on one queue it is the only way to tell which machine ran, failed or lost an attempt.

**Independent Test**: An end-to-end test runs two `serve` processes with different names on one queue and one database, enqueues items, and reads, only from the facts and the queue, which Runner held each attempt; the names match the processes that ran them.

**Acceptance Scenarios**:

1. **Given** a Runner configured with the name `runner-a`, **When** it claims an item, **Then** the attempt is recorded, in the same transaction as the claim, with the Runner's name and its instance.
2. **Given** a Runner with no name in its configuration on a machine whose hostname is `Runner-B.local`, **When** it starts, **Then** its name is the hostname's first label, lowercased: `runner-b`.
3. **Given** a run of an attempt claimed by `runner-a`, **When** it records its run events and the fact that ends the attempt, **Then** every one of those facts names `runner-a` as its actor.
4. **Given** an attempt held by `runner-a` whose lease ran out, **When** `runner-b` claims the item and records that the attempt ended with `lease-expired`, **Then** that fact's actor is `runner-b`, which recorded it, and its payload names `runner-a` as the Runner that held the ended attempt.
5. **Given** an item given up after three attempts on two Runners, **When** the requester reads the fact that gives it up, **Then** its list of attempts names, for each attempt, the Runner that held it.
6. **Given** a name with a character outside the allowed set, or longer than the limit, **When** the configuration is validated, **Then** `serve` and `run-step` refuse it with exit code 2 before anything starts.

---

### User Story 2 - A restarted Runner removes what its earlier process left (Priority: P1)

An operator restarts a Runner that was killed in the middle of a run (`kill -9`, a crash, a power cut). Before it claims anything, the Runner removes the run containers and run folders its earlier process left behind on that machine, and never touches the containers of another Runner that shares the machine's Docker, nor any run still in progress.

**Why this priority**: On staging a killed Runner left its container running and its folder on disk; each leftover container keeps CPU and memory and an OpenCode server with AI provider credentials mounted. Nothing removes them today.

**Independent Test**: An integration test starts a `serve` process with a name, lets it start a run, kills it with SIGKILL, starts a container and a run folder that belong to another Runner name on the same Docker, restarts the first Runner with the same name, and checks that the first Runner's container and folder are gone before its first claim and that the other Runner's container is untouched.

**Acceptance Scenarios**:

1. **Given** a run container and a run folder left by a killed `serve` process named `runner-a`, **When** `serve` starts again with the name `runner-a` and the same runs folder, **Then** before its first claim it removes that container, proves it is gone, deletes that folder, and reports each removal on standard error.
2. **Given** a container of a running Runner named `runner-b` on the same Docker, **When** `runner-a` starts and cleans up, **Then** the `runner-b` container is untouched.
3. **Given** a `serve` process named `runner-a` already running, **When** a second `serve` with the name `runner-a` starts on the same machine, **Then** the second refuses to start with exit code 2, before it cleans or claims anything.
4. **Given** a leftover container that cannot be removed or proven gone, **When** `serve` starts, **Then** it reports it on standard error and still starts taking work; the leftover never makes a new run's container collide, since names carry the run id and attempt.
5. **Given** containers from a Runner older than this change, labelled `quatilo.runner=1` with no name, **When** a named Runner starts, **Then** it does not remove them.
6. **Given** a Runner whose earlier process was killed while an attempt it held still has a valid lease, **When** it restarts and cleans up, **Then** it removes the attempt's container and folder but leaves the attempt to end when its lease runs out, about two minutes, as in spec 005; the queue then records `lease-expired` with the earlier process as the holder.

---

### User Story 3 - A run shows its Runner where people look (Priority: P2)

An operator reading a machine's Docker containers, or a run's facts, can tell which Runner and which run each container belongs to.

**Why this priority**: It makes the cleanup's scope checkable by eye and by tests, and helps the staging investigation; it adds no new behavior beyond the labels.

**Independent Test**: A container started by a run is inspected: its labels name the Runner, the Runner's instance and the run.

**Acceptance Scenarios**:

1. **Given** a run started by `serve` named `runner-a`, **When** its container is inspected, **Then** its labels hold the Runner's name, its instance and the run's `<runId>-<attempt>`.
2. **Given** a run started by `run-step`, **When** its container is inspected, **Then** its labels hold the Runner's name from the same configuration and the command `run-step`, so no `serve` removes it.

---

### Edge Cases

- Two Runners on different machines with the same name: the queue records both under that name, told apart only by instance; nothing refuses it, since that needs a sign of life, which is in the Foundation. The docs state that each Runner's name is unique.
- A Runner renamed between two starts: the new name does not clean up what the old name left; the operator removes it by hand, as the docs say.
- A Runner restarted with another runs folder: its run folders from the earlier runs folder are not removed, since they are not under its runs folder.
- A `run-step` command running with the same configuration while `serve` starts: cleanup never removes what `run-step` started, so its run goes on (FR-010); a `run-step` killed with SIGKILL leaves its container and folder for the operator, as today.
- A hostname whose first label breaks the name rule, such as one that is empty, has an underscore or is longer than 63 characters: the configuration must name the Runner, and `serve` and `run-step` refuse to start with exit code 2.
- Tests on one development machine share its hostname: every test that starts `serve` or `run-step` gives a unique name, so a test's cleanup never removes another test's or another worktree's containers.
- Run events written while PostgreSQL is unreachable are still lost as in spec 005; the identity in the facts changes nothing there.
- A lease-expired attempt ended by a Runner that never held it: its fact's actor is the Runner that recorded the end, and the holder is in the payload (User Story 1, scenario 4).

## Requirements *(mandatory)*

### Functional Requirements

#### The Runner's identity

- **FR-001**: Every Runner process MUST have an identity made of a **name** and an **instance**. The name is stable across restarts and readable by people; the instance is new each time a process starts, so two processes never share one.
- **FR-002**: The name MUST come from an optional field of the Runner's configuration and, when absent, from the machine's hostname: its first label, before the first dot, lowercased. A name MUST hold only lowercase letters, digits and hyphens, start and end with a letter or digit, and have 1 to 63 characters; a name that breaks this, or a hostname that gives none, MUST refuse the configuration with exit code 2 before anything starts.
- **FR-003**: The instance MUST be a new random identifier chosen when the process starts, never reused.
- **FR-004**: A second `serve` with the same name on the same machine MUST refuse to start with exit code 2 while the first runs, before it cleans or claims anything. Same names on different machines are not refused; the docs state that each Runner's name is unique.

#### Who claimed each attempt

- **FR-005**: The work queue MUST record, for every attempt, the identity of whoever claimed it, given by the claimer at claim time and stored in the same transaction as the claim. The queue MUST NOT interpret it, and MUST keep it unchanged when the attempt ends, by a finish or by a lease that ran out. Items enqueued before this change have no attempts with an identity; data before the first release is disposable (`bun run db:recreate`).
- **FR-006**: The Runner MUST claim with its identity, and every attempt the Runner claims MUST name it.

#### The identity in the facts

- **FR-007**: Every fact the Runner records MUST name the Runner that recorded it as its actor, a component, with an id built from its name: `runner/<name>`. The producer stays `runner`.
- **FR-008**: The fact that ends an attempt MUST name, in its payload, the identity (name and instance) of the Runner that held the attempt, which differs from the actor when another Runner records that the attempt's lease ran out. When the fact gives the item up or completes it, each attempt in its list MUST name the identity of the Runner that held it, whenever the queue recorded it.
- **FR-009**: The step result (`result.json` of `run-step`, and the `result` inside the fact that ends an attempt) MUST NOT change: only the facts and the queue carry the identity.

#### Cleanup at start

- **FR-010**: Before its first claim, `serve` MUST remove every run container and run folder that an earlier `serve` process of the same name left behind, and only those: a container labelled with this Runner's name as started by `serve`, and a run folder under its runs folder marked the same way. A folder whose process died before marking it, the instant after creating it, holds nothing yet and stays for the operator. Since no other `serve` of that name runs on the machine (FR-004), none of them is in progress. It MUST NEVER remove a container or folder that `run-step` started, which may be in progress, one labelled with another name, one with no name label, or anything outside its runs folder.
- **FR-011**: The Runner MUST prove each removed container gone as it does at the end of a run (the page, "Absence proven"), and MUST report each removal, and each removal that failed, on standard error only, with no fact. A removal that fails MUST NOT stop the Runner from starting.
- **FR-012**: Every run container MUST carry labels with the Runner's name, its instance and the run's `<runId>-<attempt>`, whether `serve` or `run-step` starts it.
- **FR-013**: Cleanup MUST NOT change the queue: an attempt that the earlier process held ends only when its lease runs out, as in spec 005.

#### Tests and docs

- **FR-014**: Fast tests MUST cover the name's validation and default, the instance, the actor and payload of every Runner fact, the holder in lease-expired and given-up facts, and the decision of what cleanup removes, with fakes and no Docker or database. Tests against PostgreSQL MUST cover the identity stored at claim and kept through every ending; tests against Docker MUST cover cleanup after SIGKILL and that another name's container survives.
- **FR-015**: Every test that starts `serve` or `run-step` MUST give a name unique to that test run, so tests in parallel worktrees on one machine never remove each other's containers.
- **FR-016**: The pull request MUST update the docs it leaves outdated: the page (the identity, the configuration's name, the container labels, cleanup at start, and "Nothing stays behind"), docs/architecture/communication.md (an attempt names who claimed it; the Runner's actor), docs/architecture/overview.md where it says who writes what, docs/status/build.md (Runner identity built; sign of life still in the Foundation), the contracts' exported JSON Schemas, `apps/runner/AGENTS.md` and `packages/work-queue/AGENTS.md`.

### Key Entities

- **Runner identity**: who a Runner process is, a name and an instance (FR-001).
- **Runner name**: stable and readable by people, from the configuration or the hostname, unique per Runner by rule (FR-002, FR-004).
- **Runner instance**: a new random identifier for each start of a process (FR-003).
- **Attempt holder**: the identity recorded with an attempt when it was claimed (FR-005).
- **Leftover**: a run container or run folder of this Runner's name whose run no live process holds (FR-010).

## Out of Scope *(mandatory)*

- The Runners' sign of life, a Runner stopping itself after about two minutes without PostgreSQL beyond spec 005's lease rule, and the Orchestrator declaring `runner.lost` (Foundation; docs/architecture/communication.md, Runners).
- Refusing two Runners with the same name on different machines (needs the sign of life).
- A registry or table of Runners, or a fact recorded when a Runner starts or stops.
- A wait between attempts, growing or fixed; it gets its own pull request.
- Changing the container's `/tmp` to allow executing files, for OpenCode's bundled ripgrep; it gets its own pull request.
- Removing containers or folders of Runners from before this change, or of another name; the old staging leftovers are removed by hand once.
- A dashboard; this spec only makes the data available in the facts and the queue.
- Cleanup by `run-step`; only `serve` cleans at start.

## Deployment Context *(mandatory)*

- Runners run on engineers' machines and on Pilot or staging machines, macOS or Linux, with Docker, next to the company's PostgreSQL; on staging today, two Runners on two machines take from one queue in one machine's PostgreSQL, as the lead of this work reports.
- Each machine has its own Docker; a Docker is shared only by the processes of that machine, which may include several Runners and test runs.
- The session container still has open network access and can read the credentials folder until the Foundation (docs/status/build.md); a leftover container keeps that access, which is why cleanup matters.
- Before the first release, data is disposable: `bun run db:recreate` may drop items and attempts that have no identity.

## Critical Invariants *(mandatory)*

Each of these needs proof that its test fails without the behavior: break the behavior, run the test, see it fail, restore it.

- **CI-001**: Cleanup never removes a container labelled with another Runner's name, a container with no name label, or the container or folder of a run in progress (FR-010, SC-003).
- **CI-002**: Every attempt the Runner claims records its identity in the claim's transaction, and the identity never changes after (FR-005, FR-006, SC-001).
- **CI-003**: The fact that ends an attempt names the Runner that held it, also when another Runner records that its lease ran out (FR-008, SC-002).

## Success Criteria *(mandatory)*

### Measurable Outcomes

Each acceptance criterion MUST be verifiable by a deterministic test or script. Quatilo's own development specs do not require production metrics, launch metrics or rollback metrics.

- **SC-001**: With two `serve` processes of different names on one queue and 20 items that each fail with `request-invalid`, so no container starts and no model is called, every attempt's recorded holder matches the process that claimed it, read only from the queue and the facts, with no journal; success, retries across Runners and given-up items are covered by SC-002.
- **SC-002**: A test where one Runner's lease runs out and another Runner claims the item shows a lease-expired fact whose actor is the second Runner and whose payload names the first; a given-up item's fact names the holder of each of its attempts.
- **SC-003**: After a `serve` killed with SIGKILL during a run restarts with the same name, its leftover container is proven gone and its run folder deleted before its first claim, while a container labelled with another name and a container with no name label are still there.
- **SC-004**: A second `serve` with the same name on the same machine exits with code 2 and removes nothing.
- **SC-005**: Invalid names (an uppercase letter, an underscore, 64 characters, an empty string) are refused with exit code 2, and the default from a hostname `Runner-B.local` is `runner-b`.
- **SC-006**: The full check passes, the contracts' JSON Schemas match the exported files, and screenshots of every changed page are reviewed.

## Assumptions

- Spec 005 is on `main` (f5853d7); this spec reuses its queue, facts and Runner. PR #32 (a `request-invalid` item is given up at once) is open and touches the queue's finish path; if it merges first, this branch is rebased on `main` before the plan.
- The queue stores the claimer's identity as given and stays free of any component's logic (packages/work-queue/AGENTS.md).
- The Runner already uses the database's time for leases and records facts in the transactions spec 005 defined; nothing changes there.
- The actor's id format `runner/<name>` keeps a Runner from colliding with the component ids `studio` and `orchestrator`, which are also actors of kind component.
- The identity is not secret: names and instances may appear in facts, labels and standard error.
