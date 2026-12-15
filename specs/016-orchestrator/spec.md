# Feature Specification: The Orchestrator, up to the merge

**Feature Directory**: `specs/016-orchestrator`

**Created**: 2026-12-08

**Status**: Implemented; artifact review done in two rounds

**Input**: User description (translated from Portuguese and condensed): "Spec 016: the Orchestrator, first delivery, up to the merge, no deploy. `apps/orchestrator` as `docs/architecture/orchestrator.md` describes: listeners in the workspace start an execution on an artifact from a fact, such as the plan flow's run finished; it executes only a version a person approved; an execution is a declarative flow of steps with no people in the middle: session steps run through the Runner on the queue, the request carrying the artifact's branch (the sibling spec 015-runner-repositories makes the Runner prepare the repositories, commit, push and open the pull requests: build against the contract the page and that spec define, behind a port with a fake; do not implement the Runner's side); every session step ends with the outcome file: done goes to the next step, failed goes back to the step the execution names within its limit (`onFail` with `backTo` and `max`), needs cancels the execution run; the declared `merge` step watches the artifact's pull requests through the code-host port (a GitHub adapter and a fake; one fine-grained token from the workspace's `.env`, never seen by a session), updates a branch that is only behind, merges in the order of the services' dependencies when all are ready, sends a conflict or a failing check back to the step the execution names as a retry within that step's limit, and on a partial merge retries, then stops and calls a person, with no automatic revert. Running again: Studio records a request from a person holding a role the execution names, from scratch by default or continuing from the branch, with an optional note; the Orchestrator reacts and the session receives the notes of every request in order; cancelling by a person per the page. Studio and the app show the execution run on the artifact (steps, state, outcomes, attempts, pull requests, why it stopped) with running again and the note for the right roles, with what the Studio API needs for that. Facts, ports and rules as the page lists. Scripts, deploy, flags, metrics and what makes a change critical are out. `quatilo up` also starts the Orchestrator. The example workspace has one execution `implement` (implement, validate with a skill, merge) started by a listener when the plan's flow finishes. Proof: an approved plan, an execution, changes in two local repositories with a dependency, pull requests in the fake code host merged in order, and the failure paths: validation fails and returns, limit exhausted, needs cancels, run again from scratch with a note, stale approval refused. Tests never touch GitHub or any network code host, nor the staging database."

## Clarifications

### Session 2026-12-08

The questions went to the lead of this work, who answered following what the maintainer already decided.

- Q: Is the delivery split into two pull requests? → A: Yes. This spec, 016, is the Orchestrator up to the merge, with no change to the Studio web app, and keeps whatever the Orchestrator needs to be testable end to end without the app. Running again with a note, cancelling by a person, and the execution run on the artifact in the Studio API and the web app are a later spec, after spec 014 merges.
- Q: Who may cancel an execution run that is going? → A: A person holding one of the roles under `restart`, as the page presumes; the lead's call, built by the later spec.
- Q: Is a pull request of a repository that runs no checks ready? → A: Yes, as soon as it is mergeable. The validation step, a skill, is the main gate, and a repository's checks are a complement to need less of over time. No checks configured is a known state of the repository, not an absent signal; a check that exists and has not reported is not ready.
- Q: May this delivery change the Runner and CLI to keep the token out of every session? → A: Yes. The Runner excludes workspace `.env` files from sessions, and `quatilo up` supplies the Runner's code token and cache outside the workspace. This overrides the original instruction not to change the Runner.

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script. Quatilo development specs do not require production metrics.

The people are the **harness engineers**, who write the workspace's listeners, executions and services, and the **contributors and approvers** of `docs/product/people.md`, who approve the plan. The behavior belongs to the **Orchestrator**, except where a requirement names **Studio** (its `step.finished` fact gains the version's files) or the **Runner** (Git and pull requests, built by spec 015, which this spec only uses through the queue).

### User Story 1 - An approved plan reaches `main` with no person in the middle (Priority: P1)

People approve the plan of a change in Studio. When the flow that holds the plan finishes, a listener in the workspace starts the execution `implement` on the same artifact. The Orchestrator checks that every version it hands the sessions finished with people's approval, asks the Runner, through the work queue, for the implementation session on the artifact's branch, then for the validation session, and when both end done, the `merge` step finds the artifact's pull requests in the two repositories the change touched, waits until both are ready and merges them, the service that the other depends on first. The execution run finishes.

**Why this priority**: It is the Orchestrator's reason to exist and the Pilot's path from an approved plan to the merge.

**Independent Test**: An end-to-end test with the Orchestrator's process, Studio's process, the real queue and fact log, a test that plays the Runner on the queue over two local bare Git repositories, and a local stand-in for the code host's API backed by the fake code host: the change flow is approved through the Studio API, and the test reads the Orchestrator's facts, the work items it enqueued and the order of the merges.

**Acceptance Scenarios**:

1. **Given** a workspace whose listener names `flow-run.finished` of the flow `change` and the execution `implement`, **When** a `change` flow run finishes on an artifact, **Then** the Orchestrator records that an execution run of `implement` started on that artifact, with the execution's version, and enqueues one `session.run` work item for the step `implement`.
2. **Given** the step `implement` dispatched, **When** the work item is read, **Then** it carries the step's skill, model, context limit and timeout, the artifact's branch, the final version of every finished flow step of the artifact by path and hash, and the step's input, and never the code host's token.
3. **Given** the Runner ended the `implement` attempt with an outcome file saying done, **When** the Orchestrator reads `run.attempt-ended`, **Then** it records the step ended done and dispatches `validate`.
4. **Given** `validate` ended done and the code host holds an open pull request on the artifact's branch in each of two repositories, where service `web` depends on service `api`, **When** both pull requests are mergeable with their checks green, **Then** the Orchestrator merges `api`'s first and `web`'s second, records each merge and records the execution run finished.
5. **Given** a fact that names no listener's fact, or a `flow-run.finished` of another flow, **When** the Orchestrator reads it, **Then** it starts nothing.
6. **Given** the Orchestrator read a `flow-run.finished` and started an execution run, **When** it reads the same fact again after a restart, **Then** it starts nothing more.

---

### User Story 2 - Only approved work runs (Priority: P1)

The Orchestrator hands a session only versions that finished by their step's rule with a person's approval, and checks it again every time it dispatches a step. A missing, stale or mismatched approval cancels the execution run with the reason, and nothing is dispatched.

**Why this priority**: Principle III of the constitution; no configuration may remove it.

**Independent Test**: Fast tests of the domain decision with facts as data, and an integration test where the facts of the artifact are written so that the plan's approval points to an earlier version than the one that finished, or the step has a newer version than the approved one.

**Acceptance Scenarios**:

1. **Given** a finished `change` flow run whose plan's final version has a counted approval from a person, **When** the execution run dispatches a step, **Then** the step is dispatched.
2. **Given** the plan's approval points to version 1 while the step finished on version 2 (mismatched), **When** the execution run would dispatch a step, **Then** it is cancelled with the reason naming the step and the version, and no work item is enqueued.
3. **Given** a newer version of the plan recorded after the approved one (stale), **When** the execution run would dispatch a step, **Then** it is cancelled the same way.
4. **Given** a finished step with no counted approval of its final version, or a counted revision request as a person's last reaction on it (missing), **When** the execution run would dispatch a step, **Then** it is cancelled the same way.
5. **Given** an execution run past its first step, **When** a later step is dispatched, **Then** the approvals are checked again before it is enqueued.

---

### User Story 3 - A step that fails goes back by itself, within its limit (Priority: P1)

A validation that fails sends the execution back to the step it names, carrying the reason, up to the limit that step declares; every return to a step counts in that step's one limit, whichever step sent it back. Past the limit, or from a step with no `onFail`, the execution run is cancelled and shows the reason. A step whose session ends needing a decision, an input or a change to the plan cancels the execution run and shows what it needs. A missing or malformed outcome file counts as a failure.

**Why this priority**: The native retry and cancelling are the execution's two ways to recover.

**Independent Test**: Fast tests of the next-step decision; the end-to-end test drives each path through the queue with the test playing the Runner writing each outcome file.

**Acceptance Scenarios**:

1. **Given** `validate` declares `onFail: { backTo: implement, max: 3 }`, **When** `validate` ends failed with a reason, **Then** the Orchestrator records the step sent back to `implement` with the reason, the count 1 of 3, and dispatches `implement` with the reason in its input.
2. **Given** `implement` already received 3 returns, **When** `validate` fails again, **Then** the execution run is cancelled with the reason that its limit is exhausted and the last failure.
3. **Given** a step without `onFail`, **When** it ends failed, **Then** the execution run is cancelled with the reason.
4. **Given** any session step, **When** its outcome file says needs, with what it needs, **Then** the execution run is cancelled with what the session needs, and nothing more is dispatched.
5. **Given** a session that ended without error but wrote no outcome file, or one that is not valid, **When** the Orchestrator reads the attempt's end, **Then** the step counts as failed with a reason saying the outcome is missing or invalid.
6. **Given** a work item the queue gave up after its attempts, **When** the Orchestrator reads the attempt's end, **Then** the step counts as failed, with the Runner's diagnostic as the reason.
7. **Given** a step sent back by the `merge` step and later by `validate`, **When** the counts are read, **Then** both returns counted in the one limit of the step they returned to.

---

### User Story 4 - The merge step, its waits and its failures (Priority: P1)

The `merge` step waits for the artifact's pull requests. A pull request that is only behind its base branch is updated through the code host, and the step waits for its checks again. A conflict or a failing check sends the execution back to the step the merge step names, as a retry within that step's limit, and the request of that retry asks the Runner to bring the base branch into the artifact's branch first. When one repository merged and another cannot, the merge step tries again, and if it still cannot, the execution run stops and calls a person; nothing reverts the merged repository. A merge whose answer was lost is never repeated blindly.

**Why this priority**: The merge is the last effect of the first delivery and the only one the Orchestrator itself performs.

**Independent Test**: Fast tests of the merge decision on pull request states as data, the use case with the fake code host, and the end-to-end test through the local stand-in.

**Acceptance Scenarios**:

1. **Given** a pull request behind its base with no conflict, **When** the merge step observes it, **Then** it asks the code host to update the branch, records it, and merges nothing until the pull request is ready again.
2. **Given** a pull request with a conflict, **When** the merge step observes it, **Then** the execution goes back to the step its `onFail` names, with the conflict as the reason, counted in that step's limit, and that step's work item asks the Runner to bring the base branch in first.
3. **Given** a pull request with a failing check, **When** the merge step observes it, **Then** the execution goes back the same way, the reason naming the repository and the check.
4. **Given** checks still running, or a mergeability the code host has not computed yet, **When** the merge step observes it, **Then** it waits and observes again later.
5. **Given** two pull requests, the first merged and the second refused by the code host, **When** the merge step tries again within its attempts and the second still cannot merge, **Then** the execution run stops for a person with the reason, the first stays merged and nothing is reverted.
6. **Given** a merge whose answer was lost, **When** the Orchestrator tries again, **Then** it first reads the pull request from the code host and records it merged if it is, merging only if it is not; when it cannot read it, the execution run stops for a person.
7. **Given** the merge step waits longer than its declared time without every pull request being ready, **When** the time passes, **Then** the execution run is cancelled with the reason, or stops for a person when a pull request of the run already merged.
8. **Given** no open pull request on the artifact's branch in any declared repository, **When** the merge step starts, **Then** the execution run is cancelled with the reason that there is nothing to merge.

---

### User Story 5 - One command starts the Orchestrator too (Priority: P2)

An operator runs `quatilo up` with the workspace and credentials folders; the Orchestrator starts with Studio, the Runner and the web app, with the components' database user, and stops with them.

**Why this priority**: The Pilot starts with one command.

**Independent Test**: The CLI's tests check the processes `quatilo up` starts and the Orchestrator's arguments and environment.

**Acceptance Scenarios**:

1. **Given** `quatilo up`, **When** it starts, **Then** it starts the Orchestrator with the workspace folder and the components' database user, after the schema is ready, and Ctrl-C stops it with the others.
2. **Given** a workspace with no listeners, executions or services, **When** the Orchestrator starts, **Then** it runs and starts nothing.

### Edge Cases

- The workspace's execution file changes while a run is going: the run keeps the copy it started with; a request to run again uses the file as it is then.
- A listener names an execution that does not exist or is invalid: the Orchestrator records nothing started for it and reports the problem on standard error, and the reader moves on; the fact is not handled again.
- An artifact whose execution run stopped for a person: a listener starts nothing on it.
- The `.env` lacks the code host's token, or a service names a repository outside the code host: an execution with a `merge` step is cancelled when it starts, with the reason, before any session is dispatched.
- An artifact already has an execution run going: a listener that would start another starts nothing.
- A late `run.attempt-ended` from an attempt the queue no longer considers current: the queue refuses its result, so the Orchestrator reads only the attempt that ended the work item.
- The `run.attempt-ended` of a work item the Orchestrator did not enqueue, such as a Studio round: ignored.
- A step's result arrives after its execution run was cancelled: recorded with the step, it starts nothing.
- A pull request whose repository runs no checks: ready as soon as it is mergeable; a check that exists and has not reported keeps it waiting.
- The Orchestrator restarts in the middle of a merge: it reads the merge step's state from its store and checks every merge it had started through the code host before doing anything else.
- The Orchestrator starts on a database whose fact log already holds facts from before it first ran, such as staging: those facts start nothing.
- Services' dependencies form a cycle, or name a service that does not exist: the services are invalid, and an execution with a `merge` step is cancelled when it starts.
- A pull request's checks include one that is neutral or skipped: it does not block; any failed, cancelled, timed out or action-required check fails it.

## Requirements *(mandatory)*

### Functional Requirements

#### Workspace (Orchestrator)

- **FR-001**: The Orchestrator MUST read `listeners/`, `executions/` and `services/` from its copy of the workspace each time it uses them, and validate each file with a strict schema that refuses unknown keys; an invalid file is refused whole, with its problems on standard error, and never half used.
- **FR-002**: A listener MUST name one fact type, the flow whose run it concerns when the fact is about a flow run, and the execution it starts. Only `flow-run.finished` and an execution to start are accepted in this delivery.
- **FR-003**: An execution MUST hold an id, an integer version, a name, the roles under `restart`, and an ordered list of steps with unique ids, each either a session step (skill, model, context limit, optional timeout, optional `onFail`) or the `merge` step (optional wait time, optional `onFail`); an execution has at most one `merge` step, and it is the last. A skill MUST exist in the workspace's `.opencode/skills/`. `onFail.backTo` MUST name an earlier step; the limit of a step MUST be declared by at least one `onFail` naming it, and every `onFail` that names it with a limit MUST agree.
- **FR-004**: A service MUST hold an id, its repository, its base branch and the ids of the services it depends on, in the format spec 015 defines for the Runner; the Orchestrator refuses services that name an unknown service or form a cycle.

#### Starting an execution run (Orchestrator)

- **FR-005**: The Orchestrator MUST read the fact log in order from the position it stores, and store the position in the same transaction as what it started or recorded, so a fact read again starts nothing twice. On its first start against a database, its position MUST begin after the last fact already written.
- **FR-006**: For a fact a listener names, the Orchestrator MUST start an execution run of the listener's execution on the fact's artifact, keeping a copy of the execution as the workspace holds it then, unless the artifact has an execution run going or stopped for a person.
- **FR-007**: The artifact's branch MUST be the same for every execution run and every repository: a fixed prefix and the artifact's id.

#### Approval (Orchestrator)

- **FR-008**: Before it enqueues any step, starts the `merge` step and records each merge as started, the Orchestrator MUST check, from the fact log, every flow step version it hands the session: the step finished on exactly that version; at least one counted approval by a person points to exactly that version; no counted revision request is a person's last reaction on it; and no later version of that step exists. Any other state MUST cancel the execution run with a reason that names the flow, the step and the version, and enqueue nothing.

#### Session steps (Orchestrator)

- **FR-009**: A session step MUST be enqueued as one `session.run` work item, in the transaction that records the step's start, carrying the step's skill, model, context limit and timeout (1800 seconds by default), fixed instructions written by the Orchestrator, the final version of every finished flow step of the artifact by path and hash, named after its flow and step, the artifact's branch, whether the Runner must start the branch again from the base branch, whether it must bring the base branch in first, and the input: the execution, the step, the artifact, the branch, and what failed when the step was sent back. The input has a place for the notes of requests to run the execution again, empty until the later spec records them.
- **FR-010**: The Orchestrator MUST read the outcome file from the output of the attempt that completed the work item: done goes to the next step, or finishes the run after the last; failed follows the step's `onFail` within the limit of the step it names, carrying the reason, and otherwise cancels the run with the reason; needs cancels the run with what the session needs. A missing or invalid outcome file, a result that did not succeed and a work item given up MUST count as failed.
- **FR-011**: Every return to a step MUST count in that step's one limit, whichever step sent it back; past the limit the execution run is cancelled with the reason that the limit is exhausted and the last failure.
- **FR-012**: The Orchestrator MUST run one step of an execution run at a time and never enqueue a step while another of the run is waiting for its end.

#### Merge step (Orchestrator)

- **FR-013**: The merge step MUST find, through the code host, the open pull request whose head is the artifact's branch in each repository the services declare, and act on all of them together; a service with no open pull request on the branch when the merge step first observes takes no part. A pull request the step already observed is read again by its number: one closed without merging since cancels the run, or stops it for a person when another already merged. When every one is open, the code host does not report it blocked by its own rules, and it is mergeable with no conflict and every check it has passed, neutral or skipped, a repository with no checks configured counting as ready and a check that exists and has not reported as not ready, it merges them one at a time in the order of the services' dependencies, a service before those that depend on it, each at the head it observed; it never merges a pull request whose head changed since. A check list the code host returns only in part counts as a check that has not reported. A code host that cannot be reached during an observation means waiting and observing again.
- **FR-014**: A pull request that is only behind its base, with no conflict, MUST be updated through the code host once per head it was observed at, recorded, and observed again before any merge; a refused update means waiting.
- **FR-015**: While no pull request of the run has merged, a conflict or a failing check MUST send the execution back to the step the merge step's `onFail` names, counted in that step's limit, with the repository and the conflict or the check as the reason, and the work item of that step MUST ask the Runner to bring the base branch in first. Without `onFail`, it cancels the run. Once one has merged, a conflict or a failing check stops the run for a person instead.
- **FR-016**: The merge step MUST record before each merge that it is merging that pull request, and after it the answer. A merge whose answer is unknown MUST be checked through the code host before anything else: merged is recorded as merged; open is merged again; when it cannot be checked, the run stops for a person.
- **FR-017**: A merge the code host refuses MUST be tried again at the next observation, up to three refusals in the merge step; the third cancels the run while nothing merged. When at least one pull request of the run merged and another cannot, the merge step MUST try the remaining merges again, up to three attempts, and then stop the run for a person, naming what merged and what did not; nothing reverts a merged repository. Any later reason that would cancel such a run stops it for a person instead.
- **FR-018**: The merge step MUST observe the pull requests again on an interval, and cancel the run, or stop it for a person when something already merged, when its wait time passes, 60 minutes by default, without every pull request ready; with no open pull request at all it MUST cancel the run with the reason that there is nothing to merge. Each time the merge step starts, its wait and its refusals start again. Services, `orchestrator.yaml` or `.env` that are invalid or unreadable, a missing token or a repository off the code host, checked when the execution run starts and again when the merge step starts, cancel the run (`setup`); during the merge step's wait they mean waiting.
- **FR-019**: The code host MUST be reached only through one port that finds a pull request by branch, reads its state and checks, updates its branch and merges it; its GitHub adapter MUST read one token from the workspace's `.env`, and the token MUST NOT appear in a work item, a fact, the Orchestrator's store or a log line.

#### Facts (Orchestrator)

- **FR-020**: The Orchestrator MUST record as facts, with itself as actor and the artifact in the envelope: an execution run started (with its execution, version and cause), a step started, a step ended with its outcome and reason, a step sent back with the reason and the count, a pull request's branch updated, a pull request merged, an execution run cancelled with why (a failure, a need or an approval), an execution run stopped for a person with why, and an execution run finished.
- **FR-021**: The Orchestrator MUST never call Studio or a Runner, never record an artifact version or an approval, and never read, store or pass code.

#### Starting (CLI) and the example workspace

- **FR-022**: `quatilo up` MUST start the Orchestrator with the workspace folder and the components' database user, and stop it with the other processes.
- **FR-023**: `examples/workspace` MUST hold a listener that starts `implement` when the flow `change` finishes, the execution `implement` with a session step `implement`, a session step `validate` running a skill that validates the branch with `onFail: { backTo: implement, max: 3 }`, and a `merge` step with `onFail: { backTo: implement }`, the skills they name, two example services where one depends on the other, and a `.gitignore` that names `.env`; nothing in it names a real repository.

#### Proof

- **FR-024**: No test MUST reach GitHub or any code host on the network, or the staging database: the code host is the fake, or the GitHub adapter against a local stand-in, and the repositories are local bare Git repositories.
- **FR-025**: The tests MUST add no paid model request to the full check.

### Key Entities

- **Listener**: a workspace file: the fact, the flow, the execution to start.
- **Execution**: a workspace file: id, version, name, `restart` roles, steps (session or merge) with `onFail`. An execution run keeps its copy.
- **Service**: a workspace file: id, repository, base branch, dependencies.
- **Execution run**: one run of an execution on an artifact: its copy of the execution, its cause (a listener's fact or a person's request), the branch, the current step, the returns counted per step, its state and why it ended.
- **Step start**: one dispatch of a step in a run: its work item, its outcome, reason and what it needs.
- **Merge state**: for the run's merge step, each pull request observed with its head, whether a merge was started and its answer.
- **Outcome file**: what a session step writes when it ends: done, failed with a reason, or needs with what it needs.

## Out of Scope *(mandatory)*

- The Runner's code-session implementation: preparing repositories, using the Git credential, commits, pushes, opening pull requests and the per-repository report (spec 015). Isolating the workspace and configuring the token and cache remain in scope, as clarified above.
- Scripts, `.env` variables for scripts, deploy, feature flags, metrics, gates and experiments.
- What makes a change critical and an engineer's evaluation of code.
- Listeners that start a flow or run a script; facts other than `flow-run.finished` in listeners.
- Steps in parallel, and more than one execution run going on an artifact.
- `runner.lost`, the Runners' sign of life and the recovery of a lost Runner's work.
- Code hosts other than GitHub, plugins, and separate identities per component.
- Running an execution again, cancelling one by a person, and showing execution runs in the Studio API and the web app: the later spec of this split.
- Any change to the Studio web app.
- Notifying a person outside Quatilo when a run stops: "calls a person" is the run's state shown on the artifact.
- Editing the approved plan from a note.

## Deployment Context *(mandatory)*

The Orchestrator runs as a process on the company's machine next to Studio, from the repository with Bun, started by `quatilo up`, connecting to PostgreSQL as the components' database user, with no port of its own: nobody calls it. It reaches the outside world only through the code host's API with one fine-grained token from the workspace's `.env`, limited to the company's repositories. Studio's API and the web app stay on `127.0.0.1` or the local network as today. Staging follows `main` with its own workspace.

## Critical Invariants *(mandatory)*

- **CI-001**: No step is enqueued and no merge starts unless every flow step version it hands the session finished with a person's counted approval of exactly that version and has no later version (FR-008).
- **CI-002**: A missing or invalid outcome file, a failed result or a given-up work item never counts as done (FR-010).
- **CI-003**: A merge whose answer is unknown is never repeated before the code host says the pull request is not merged (FR-016).
- **CI-004**: Pull requests merge only when every one of the run's pull requests is ready, and in the order of the services' dependencies (FR-013).
- **CI-005**: The code host's token never reaches a work item, a fact, the store or a log line (FR-019).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The end-to-end test takes an approved `change` flow run through `implement`, `validate` and `merge` into two local repositories with a dependency, and the stand-in code host records the two merges in dependency order.
- **SC-002**: The end-to-end and fast tests prove each failure path: a validation that fails and returns, a limit exhausted, needs cancelling, a stale or mismatched approval refused, a conflict and a failing check sent back, a branch only behind updated, a partial merge stopped for a person, and a lost merge answer checked.
- **SC-003**: Each critical invariant's test fails when its behavior is removed.
- **SC-004**: The full `bun run check` passes with no more paid requests than before this spec.
- **SC-005**: Every changed docs page builds and is reviewed in screenshots from the disposable browsers.

## Assumptions

- The flow whose finish starts the execution is `change`, which holds the plan on `main` and in spec 013's bet cycle alike.
- The formats of listeners, executions, the outcome file, the Orchestrator's facts and Studio's request facts are the Pilot's, written in this spec's contracts; the architecture pages keep showing them as illustrations, and Status says so.
- The outcome file is `outcome.json` at the root of the session's output files: `{"outcome": "done"}`, `{"outcome": "failed", "reason": "…"}` or `{"outcome": "needs", "need": "decision" | "input" | "plan-change", "reason": "…"}`.
- The branch prefix is `quatilo/`, so the branch is `quatilo/<artifact id>`; it is not configurable in this delivery.
- The token's variable in `.env` is `QUATILO_GITHUB_TOKEN`; the GitHub adapter's address is GitHub's public API unless the Orchestrator's options name another, which the tests use for the local stand-in.
- The code host merges with its default merge method.
- The fields spec 015 adds to the `session.run` request, the branch and the two flags, follow that spec once it merges; until then this spec defines them in the contract and adapts at `bun run feature:sync`.
- Studio's `step.finished` fact gains the paths and hashes of the version's files, so the Orchestrator learns what to hand the sessions from facts alone.
- The envelope of the Orchestrator's work items names, as its flow run, the flow run whose finish started the first execution run on the artifact.
