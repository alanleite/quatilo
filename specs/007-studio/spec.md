# Feature Specification: The Studio, first delivery

**Feature Directory**: `specs/007-studio`

**Created**: 2026-12-08

**Status**: Implemented

**Input**: User description (translated from Portuguese): "Spec 007 of Quatilo: the Studio, first delivery. docs/architecture/studio.md, approved by Alan today, is the design you implement. Scope of this delivery (Alan wants to test Studio ↔ Runner end to end as early as possible): the Studio as an API (REST + JSON, plus a refresh-only live signal) with artifacts (own table, one flow run at a time), flows loaded from the workspace and copied into the flow run, steps with fields from the workspace catalog (text, textarea, number), dynamic fields, comments, inputs and per-person snapshots at reaction, the single rule (minimum people + roles; approve / request revision), rounds as session.run on the queue with self-healing (up to 3 attempts in total, invalid result tells the next attempt what was wrong), versions recorded from run.attempt-ended, local accounts (free username + password hash) behind an authentication port and roles from teams/ behind a roles port, three database users, `quatilo up` starting Studio + one Runner + PostgreSQL (no Orchestrator), `quatilo user add`, run from the repo with Bun; example flows: idea (a form with a textarea, then an AI step filling problem/audience/value with dynamic questions) then spec → plan with approval by role. OUT of this spec: the React web app (its own spec, right after; design the API so it can be built on it), `quatilo template`, mockups (second delivery), plugins' interface, Orchestrator. Proof at the end: full `bun run check`, an end-to-end test of the idea flow through the real queue and Runner."

## Clarifications

### Session 2026-12-08

Run in delegated mode. The design questions were answered by Alan on 2026-12-08 and are recorded in docs/architecture/studio.md, "the page" below; the input above fixes the scope. No question was left that the page and the input do not answer, so none was sent to the maintainer. The choices this spec makes where the page is silent are listed under Assumptions, each as a default the maintainer can change in review.

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script. Quatilo development specs do not require production metrics.

The people in these stories are the roles of docs/product/people.md: **contributors** and **approvers**, who use Studio through its API (in this delivery through tests and API calls, since the Studio web app is the next spec); **flow designers**, who write the workspace's flows and catalog; and **platform operators**, who start Quatilo and create accounts. Every behavior belongs to **Studio** (docs/product/components.md), except the `quatilo` CLI's operator commands, which start Studio and the Runner and touch nothing of either one's decisions, and two small changes to shared code that Studio needs: a lower attempt limit per work item in the work queue, and the content store moved to a shared package so Studio can read what the Runner wrote. The Runner changes only by renaming its input `artifacts` to `versions`, as the page and docs/architecture/runner.md already name them. Where the page and this spec seem to differ, the page wins until the maintainer decides.

### User Story 1 - The idea flow runs end to end through the Runner (Priority: P1)

An operator starts Quatilo with one command, creates an account for a person of the workspace's team, and that person signs in through the API. They start the example `idea` flow on a new artifact, fill the form step's textarea and approve it. The AI step starts by itself: Studio asks the work queue for a session, the Runner runs it, and Studio records the version the session wrote, with `problem`, `audience` and `value` filled and, when the AI asks for them, extra input fields with questions. The person answers, requests a revision, gets a new version, and approves it; the flow run finishes.

**Why this priority**: The maintainer wants to test Studio and the Runner together as early as possible; this is the first time anything produces `session.run` for real.

**Independent Test**: An end-to-end test starts `quatilo up` with the example workspace and the Runner's test credentials, runs `quatilo user add`, and drives the flow only through the API, checking structure and facts, never model text.

**Acceptance Scenarios**:

1. **Given** `quatilo up` running with the example workspace and an account made with `quatilo user add`, **When** the person signs in, **Then** they receive a token, and every later call with it acts as that person.
2. **Given** a signed-in person, **When** they start the `idea` flow, **Then** a new artifact and flow run exist, `flow-run.started` is recorded, and the first step is open with version 1 holding the flow's declared fields.
3. **Given** the form step open, **When** the person saves their input and approves version 1, **Then** the step is finished, `version.approved` and `step.finished` are recorded with the person as actor, and the AI step is writing.
4. **Given** the AI step writing, **When** the Runner completes the session, **Then** Studio records version 1 of the AI step from the session's `fields.json`, with `problem`, `audience` and `value` each holding a value, and `version.recorded` is recorded.
5. **Given** version 1 of the AI step, **When** the person fills the required inputs, if any, and requests a revision, **Then** a second round runs and Studio records version 2.
6. **Given** version 2, **When** the person approves it, **Then** the step and the flow run are finished, and `step.finished` and `flow-run.finished` are recorded.

---

### User Story 2 - Steps move by people's reactions and the rule (Priority: P1)

Approvers react to the current version of a step: approve it, or request a revision. Studio counts the last reaction of each person on that version, against the step's rule: a minimum number of people and the roles it requires, from the workspace's `teams/`. Once the people who reacted meet the rule, a revision request starts a round and all approvals finish the step. A reaction from someone without one of the step's roles stays recorded but does not count.

**Why this priority**: Every step ends with a person's approval (constitution, principle II); the rule is the heart of Studio.

**Independent Test**: Fast tests of the pure rule with values; use-case tests with fakes; one test through the API with two accounts and the example `change` flow's role-based step.

**Acceptance Scenarios**:

1. **Given** a step requiring roles `product` and `engineering` with a minimum of two, **When** a person with both roles approves, **Then** the rule is not met, because the minimum is two people.
2. **Given** the same step, **When** a person with `product` and a person with `engineering` approve, **Then** the step is finished.
3. **Given** the same step, **When** a person with no required role approves, **Then** the reaction is recorded with their roles and marked as not counting, and the step stays open.
4. **Given** a step whose rule is met with one approval and one revision request, **When** the last counted reaction arrives, **Then** a round starts to write the next version, and no reaction is accepted until it is recorded.
5. **Given** a person who requested a revision, **When** they approve before the rule is met, **Then** only their last reaction counts.
6. **Given** a step without a revision skill, **When** a person requests a revision, **Then** it is refused.
7. **Given** a step with a required input the person left empty, **When** they react, **Then** the reaction is refused and names the input.
8. **Given** a finished step, **When** anyone saves an input, comments or reacts on it, **Then** it is refused and nothing changes.
9. **Given** a version that is no longer current, **When** a person names it in a write, **Then** the write is refused.

---

### User Story 3 - Each person fills their own inputs; everyone sees comments and history (Priority: P1)

A field that is not read-only is an input. While a version is open, each person reads only their own value of each input; everyone reads the read-only fields, every comment and the step's history. When a person reacts, Studio records a snapshot of what they filled. A finished step's content is its approved version with the snapshots of the people who approved it.

**Why this priority**: It is how people work together without steering each other (the page, "Field").

**Independent Test**: Use-case tests with two people on the fakes; one API test reading the same step as two people.

**Acceptance Scenarios**:

1. **Given** two people who saved different values in the same input, **When** each reads the step, **Then** each sees only their own value.
2. **Given** a person who reacts, **When** the reaction is recorded, **Then** it holds the person's roles at that moment and a snapshot of every input they filled with a non-empty value.
3. **Given** a comment on a field of the current version, **When** anyone reads the step, **Then** they see the comment and who wrote it; there is no way to edit or delete it.
4. **Given** a new version, **When** people read the step, **Then** its inputs are empty again and the earlier version, with everyone's inputs, comments, reactions and snapshots, is in the history, the same for everyone.
5. **Given** a finished step, **When** anyone reads it, **Then** they see the approved version and the approvers' snapshots, each marked as counting or not.

---

### User Story 4 - Rounds heal themselves, then wait for a person (Priority: P1)

A round has three attempts in all. A session that fails is retried by the queue on the same work item. A session that succeeds with a `fields.json` that does not match the step and the catalog completes its work item, and Studio enqueues a new work item for the same round, with what was wrong, and with the attempts left as its limit. When the three attempts are spent, the round fails and any person may ask again, which starts three new attempts.

**Why this priority**: AI output is unreliable; people should not see a failure that a retry fixes (the page, "Self-healing rounds").

**Independent Test**: Integration tests where the test plays the Runner on the real queue, ending attempts with chosen results, with no model call; fast tests of the result checks.

**Acceptance Scenarios**:

1. **Given** a round whose first attempt fails with a session error and whose second succeeds with a valid result, **When** the Runner ends both, **Then** one version is recorded and no `round.failed`.
2. **Given** a round whose first result is invalid, **When** Studio reads its end, **Then** it enqueues a new work item for the same round with a limit of 2 and the problems in its input, in the same transaction that records the failed check.
3. **Given** a round whose results are invalid three times, or whose attempts fail three times in any mix, **When** the third ends, **Then** `round.failed` is recorded, the step shows the round failed, and no fourth attempt starts by itself.
4. **Given** a failed round, **When** a person asks again, **Then** a new work item starts with three attempts.
5. **Given** a result whose round is no longer the step's current round, or whose file hashes are not all in the content store, **When** Studio reads it, **Then** it records no version.
6. **Given** the same `run.attempt-ended` fact read twice, **When** Studio handles it, **Then** the second time records nothing.

---

### User Story 5 - Flows and the catalog come from the workspace (Priority: P2)

A flow designer writes flows in `flows/` and components in `catalog.yaml`. Studio validates each flow strictly against the catalog and refuses an invalid flow whole, naming the problems; valid flows can be started. A flow run keeps a copy of its flow until it ends. AI may add fields to a version, only from the catalog.

**Why this priority**: Flows are configuration, never code (constitution, principle I).

**Independent Test**: Fast tests of flow and catalog validation, and of the result checks, with values; a test that loads the example workspace.

**Acceptance Scenarios**:

1. **Given** a flow with an unknown key, a field whose component is not in the catalog, a prop the component does not have, a missing required prop or a rule with fewer than one person, **When** Studio reads the workspace, **Then** the flow is refused whole with its problems, and the other flows are listed.
2. **Given** a flow whose rule requires a role nobody in `teams/` holds, **When** Studio reads it, **Then** it is valid, and its step waits until someone holds the role (the page, "Rule").
3. **Given** a flow run started, **When** the flow's file changes, **Then** the run keeps using the copy it started with.
4. **Given** a round result that drops a declared field, changes a declared field's component or props, uses a component or prop the catalog does not have, gives a required read-only field no value, or a value of the wrong type, **When** Studio checks it, **Then** it is invalid with each problem named.
5. **Given** a round result that adds a field of a catalog component, **When** Studio records it, **Then** the version holds the added field.

---

### User Story 6 - An operator starts Quatilo and creates accounts (Priority: P2)

An operator runs Quatilo from the repository with Bun. `quatilo up` starts PostgreSQL, Studio and one Runner, prepares the schema and the three database users, and stops what it started on Ctrl-C. `quatilo user add` creates a local account for a username that is in the workspace's `teams/`, storing only a hash of the password.

**Why this priority**: The maintainer tests Studio and the Runner together through it.

**Independent Test**: The end-to-end test of User Story 1 runs through both commands; fast tests of their argument checks.

**Acceptance Scenarios**:

1. **Given** Docker running, the Runner's session image present and a credentials folder, **When** `quatilo up` runs with a workspace, **Then** Studio answers on its port, the Runner takes work, and both connect to PostgreSQL as their own database users, neither as the schema's owner nor as a superuser.
2. **Given** `quatilo up` running, **When** it receives Ctrl-C, **Then** it stops Studio, the Runner and the PostgreSQL container, and the data stays for the next start.
3. **Given** a username in `teams/`, **When** `quatilo user add` runs with a password on standard input, **Then** the account exists and the stored value is not the password.
4. **Given** a username not in `teams/`, or one that already has an account, **When** `quatilo user add` runs, **Then** it is refused with exit code 2 and nothing is stored.

---

### User Story 7 - Only Studio records approvals, only from people (Priority: P1)

PostgreSQL has three database users: the schema's owner, Studio's, and one for the other components. Only Studio's may insert a `version.approved` fact, and only with a person as actor.

**Why this priority**: It is how no other component can forge an approval (docs/architecture/decisions.md, "Approvals: recorded only by Studio").

**Independent Test**: Integration tests against the development database, inserting as each user.

**Acceptance Scenarios**:

1. **Given** the components' database user, **When** it inserts a `version.approved` fact, **Then** PostgreSQL refuses it.
2. **Given** Studio's database user, **When** it inserts a `version.approved` fact whose actor is not a person, **Then** PostgreSQL refuses it.
3. **Given** Studio's database user, **When** it inserts a `version.approved` fact with a person as actor, **Then** it is stored.

---

### User Story 8 - Clients follow changes and read only what they may (Priority: P2)

A client reads a step and gets, besides its content, the actions the caller may take now; Studio checks each action again when it arrives. A client may open a stream on an artifact that only says something changed. The API never shows a content hash.

**Why this priority**: The Studio web app, the next spec, is built on this API.

**Independent Test**: API tests through the HTTP adapter with the fakes; one test that opens the stream and sees a signal after a write.

**Acceptance Scenarios**:

1. **Given** a person who already reacted on a step whose rule is not met, **When** they read the step, **Then** the actions list what they may still do, and acting outside that list is refused.
2. **Given** a client following an artifact, **When** anything on it changes, **Then** the client receives a signal with no data.
3. **Given** any response of the API, **When** it is inspected, **Then** no `sha256:` hash appears in it.
4. **Given** a call without a valid token, **When** it reaches any operation except signing in, **Then** it is refused as unauthenticated.

### Edge Cases

- A person reacts while a round is writing: refused, the version is not open.
- Two people react at the same moment on the same step: Studio handles one reaction at a time per step, so the rule is counted once with both.
- Two people start a flow run on the same artifact at the same moment: one succeeds, the other is refused because a flow run is going.
- The catalog loses a component a step uses: the next round's result fails its checks, the round fails after its attempts, a person fixes the catalog and asks again.
- The workspace's `teams/` changes between reactions: each reaction keeps the roles it recorded; the rule counts the roles each reaction recorded.
- A `run.attempt-ended` fact for a work item Studio did not create, such as one a test or the Orchestrator enqueued: Studio ignores it.
- A result that lists `fields.json` twice, none, or one that is not JSON: invalid, like any other mismatch.
- The work item of a round is given up by the queue with attempts left in the round: not possible, since each item's limit is the round's attempts left; if it happens, the round fails.
- A step with a start skill when the catalog or Studio's options cannot be read: the round fails at once with their problems, spending no attempt, and a person asks again once the workspace is fixed.
- An input value that is not of the component's value type, such as text for a `number`: refused when saved.
- A session token that expired or never existed: refused as unauthenticated.

## Requirements *(mandatory)*

### Functional Requirements

#### Workspace

- **FR-001**: Studio MUST read `flows/`, `catalog.yaml`, `teams/` and its options from its copy of the workspace folder each time it uses them, and never write to the folder.
- **FR-002**: Studio MUST validate the catalog and each flow with strict schemas: unknown keys refused; each field's component in the catalog, with only that component's props, every required prop present and each of the right type; field names unique within a step and step ids unique within a flow; a rule with a minimum of at least one person; at most a start and a revision skill; no required read-only field in a step without a start skill. An invalid flow MUST be refused whole with every problem named, without affecting the other flows.
- **FR-003**: Studio MUST use the step's model, context limit and timeout when it declares them, and otherwise the workspace's defaults from Studio's options.
- **FR-004**: Studio MUST keep a copy of the flow in each flow run when it starts and use only that copy until the run ends.

#### Artifacts and flow runs

- **FR-005**: Any signed-in person MUST be able to start a flow on a new artifact, or on an existing artifact with no flow run going. Studio MUST hold the artifact's row while it starts a flow run, so two never start at once, and record `flow-run.started`.
- **FR-006**: Every signed-in person MUST be able to read every artifact, its flow runs and the state of each step.
- **FR-007**: A flow run MUST run its steps one at a time, in order; a step MUST start by itself when the previous one finished; the flow run MUST finish when its last step finishes, recording `flow-run.finished`.
- **FR-008**: A step with a start skill MUST start with a round; a step without one MUST start with version 1 holding the flow's declared fields, recorded with `version.recorded`.

#### Inputs, comments and reactions

- **FR-009**: Each write MUST name the version the person was looking at; Studio MUST refuse it when the step finished, when the step is waiting, when a round is writing, when the round failed, or when that version is not the step's current one, checked in that order, so the first that applies is the answer.
- **FR-010**: A person MUST be able to save their own value of an input of the current version, of the value type the version recorded for that field, without reading the catalog again; while the version is open, reading a step MUST return only the caller's own input values.
- **FR-011**: A person MUST be able to comment on any field of the current version; a comment MUST show who wrote it, and there MUST be no way to edit or delete one.
- **FR-012**: A person MUST be able to approve or request a revision of the current version, and change their reaction while it is open; the last one counts. Studio MUST refuse a reaction while a required input of the person is empty, and refuse a revision request on a step without a revision skill.
- **FR-013**: Each reaction MUST be recorded as a fact, `version.approved` or `version.revision-requested`, with the person as actor, the roles they hold at that moment from the Roles port, the artifact, version and flow run in the envelope, and a snapshot of every input the person filled with a non-empty value.

#### The rule

- **FR-014**: At every reaction, one at a time per step, Studio MUST count the last reaction of each person on the current version: a reaction counts when the rule has no roles or the person held at least one of its roles; the rule is met when the counted people number at least the minimum and every required role is held by at least one counted person, a person with several roles counting in each.
- **FR-015**: Once the rule is met, Studio MUST start a round when at least one counted reaction requests a revision, and MUST otherwise finish the step, recording `step.finished`. A reaction that does not count MUST NOT hold the step.
- **FR-016**: A finished step MUST NOT change: no version, input, comment or reaction is accepted on it. Its content MUST be its approved version with the snapshots of the people who approved it, a snapshot without a counted role marked as not counting.

#### Rounds

- **FR-017**: A round MUST be one `session.run` work item, enqueued in the same transaction that records the round, with the step's skill (start for the first version, revision for later ones), model, context limit and timeout, fixed instructions written by Studio, and as versions by path and hash the final version of every finished step of the artifact and every earlier version of this step.
- **FR-018**: The round's input MUST hold the whole catalog, the step's current field structure, the structure of every finished step, the snapshots of the people who approved each finished step, and for each earlier version of this step its comments, reactions and snapshots and every person's inputs, each with the person; on a new attempt after an invalid result, also what was wrong.
- **FR-019**: Studio MUST read the Runner's `run.attempt-ended` facts with its fact reader, and for an item that completed MUST check that its round is the step's current round and still writing, that every file hash of the result is in the content store, and that exactly one `fields.json` holds a structure that keeps every field the flow declares for the step with its component and props, uses only catalog components with only their props, every required prop present and every prop of its type, names each field once, and gives every required read-only field a value of its component's value type.
- **FR-020**: A valid result MUST be recorded as the step's next version, with its field structure and its files, the `version.recorded` fact and the reader's new position, in one transaction; the new version's inputs are open and empty.
- **FR-021**: A round MUST have three attempts in all, counted across its work items. An invalid result MUST be recorded with its problems and, when attempts are left, a new work item for the same round enqueued in the same transaction, with the attempts left as its limit and the problems in its input. A round MUST fail, recording `round.failed`, when an invalid result spends the last attempt or its work item is given up.
- **FR-022**: Any signed-in person, since anyone may react, MUST be able to ask again for a failed round, which starts a new work item with three attempts.
- **FR-023**: Reading the same fact again MUST record nothing.

#### Accounts, roles and the API

- **FR-024**: Studio MUST authenticate people only through an Authentication port and read roles only through a Roles port. The first Authentication adapter MUST use local accounts: a free username and a password stored only as a hash. The first Roles adapter MUST read the workspace's `teams/`.
- **FR-025**: Signing in MUST give a token that authorizes each later call until it expires; every other operation MUST refuse a call without a valid token. A wrong password and an unknown username MUST get the same answer.
- **FR-026**: Studio MUST offer, as REST with JSON, the operations of the page's "Studio API" table: sign in, read the catalog, read the flows, start a flow run, read artifacts, read a step, read a version and its files, save an input, comment, react, ask again and follow changes.
- **FR-027**: Reading a step MUST return the current version, the caller's own open inputs, the history, every comment and reaction, the rule's progress and the actions the caller may take now; Studio MUST check each action again when it arrives.
- **FR-028**: Following an artifact MUST be a stream of signals that carry no data, one after each change to the artifact.
- **FR-029**: No response of the API MUST contain a content hash; versions are named by step and number, files by path.

#### Facts and the database

- **FR-030**: Studio MUST write the facts `flow-run.started`, `version.recorded`, `version.approved`, `version.revision-requested`, `round.failed`, `step.finished` and `flow-run.finished`, each a contract type owned by Studio, version 1. `version.approved` replaces `plan.approved` in the contracts and the fact log's check.
- **FR-031**: PostgreSQL MUST have three database users: the schema's owner, used only to create the schema; Studio's, the only one row-level security lets insert `version.approved`; and one for the other components. A check MUST refuse a `version.approved` fact whose actor is not a person. Studio and the Runner MUST connect as their own users.

#### Shared code

- **FR-032**: The work queue MUST let a requester give a work item a lower attempt limit than the taker's, which the queue applies when it decides whether the item goes back or is given up.
- **FR-033**: The step request and the `session.run` payload MUST name their input versions `versions`, and the Runner MUST write them under `/run/versions/`, as docs/architecture/runner.md says.
- **FR-034**: Studio MUST read content and check which hashes are stored through the content store the Runner writes, without importing the Runner.

#### The CLI and the example workspace

- **FR-035**: `quatilo up --workspace <folder> --credentials <folder>` MUST check Docker, the session image and its arguments before starting anything (exit 2 on a problem), start a PostgreSQL container, prepare the schema and the three users, start Studio and one Runner as their users, and on SIGINT or SIGTERM stop them and the container. The schema MUST be recreated only when the schema's SQL changed since the last start, since until the first release data may be discarded.
- **FR-036**: `quatilo user add <username> [--data <folder>]` MUST find the database and the workspace in the data folder `quatilo up` prepared, read the password from standard input, refuse a username not in `teams/` or already with an account (exit 2), and store only its hash.
- **FR-037**: The repository MUST hold an example workspace with a team, the catalog with `text`, `textarea` and `number`, the `idea` flow (a form step with a required textarea, then an AI step with read-only `problem`, `audience` and `value` whose skill may add input questions), the `change` flow (a `spec` step and a `plan` step, each with start and revision skills and a rule by role), their skills, and Studio's options.

#### Tests and docs

- **FR-038**: The end-to-end test MUST run the `idea` flow through `quatilo up`, `quatilo user add`, the API, the real queue and the real Runner with a paid model, assert only structure and facts, count its paid requests from the evidence, and stay within the full check's paid request ceiling.
- **FR-039**: The docs this delivery leaves outdated MUST be updated: Build status and Releases for what is built and `AGENTS.md` files of the touched modules; the Studio page's catalog example gains the value prop's type.

### Key Entities

- **Account**: a username, unique, and a password hash; created by an operator.
- **Session token**: a random secret given at sign-in, stored only as a hash, with the account and an expiry.
- **Artifact**: an id, who created it and when; at most one flow run going.
- **Flow run**: an artifact's run of a flow, with the copy of the flow, its state (running or finished) and its steps.
- **Step**: a flow run's step by id, with its state (waiting, writing, open, failed or finished) and its current version and round.
- **Version**: a step's version number, its field structure (each field with name, component, props, its value's type, read-only, required and, when read-only, its value) and its files (path and hash); never changed.
- **Input**: a person's value of an input of a version; replaced by the person while the version is open.
- **Comment**: a person's text on a field of a version, with the time.
- **Reaction**: a person's approve or request-revision on a version, with the roles held, whether it counts, and the snapshot of their inputs; the last one per person counts.
- **Round**: one AI writing of a version of a step, with its attempts used, its work items, its state (writing, recorded or failed) and the problems of its invalid results.

## Out of Scope *(mandatory)*

- The Studio web app (React); the next spec builds it on this API.
- `quatilo template`, and any command besides `up` and `user add`.
- The `mockup` component and any component besides what the example catalog declares, though Studio itself knows no component by name.
- The plugin interface; plugins that replace authentication or roles.
- The Orchestrator, listeners and executions; a flow run that starts another one.
- Publishing Quatilo on npm, the compiled binary and migrations; the schema is recreated.
- S3-compatible storage for large files.
- Editing a finished step; polls and votes.
- Account management beyond creating one: changing a password, removing an account, signing out.
- Rate limiting, CORS, HTTPS and any exposure beyond the operator's machine.
- Network isolation of the Runner's sessions (Foundation).

## Deployment Context *(mandatory)*

- Runs on one engineer's or operator's machine, from the repository with Bun, with Docker; Studio's API listens on `127.0.0.1` only, so only processes on that machine reach it.
- The people are the Quatilo team using it on Quatilo itself (the Pilot); accounts are created by the operator.
- PostgreSQL is a container `quatilo up` starts, listening on `127.0.0.1`; tests use the development database of `docker-compose.yml` and never the staging database.
- Sessions reach paid AI providers through the Runner with the operator's API keys; the Runner's known gaps (docs/status/build.md) stay.

## Critical Invariants *(mandatory)*

- **CI-001**: PostgreSQL refuses a `version.approved` fact from any database user but Studio's, and one whose actor is not a person (FR-031).
- **CI-002**: A finished step never changes: no version, input, comment or reaction is accepted on it (FR-016).
- **CI-003**: A step finishes only when the rule is met by counted reactions on its current version and all of them approve; a reaction on a version that is not current is refused (FR-009, FR-014, FR-015).
- **CI-004**: A version is recorded only from a valid result of the step's current round, once, however often its fact is read (FR-019, FR-020, FR-023).
- **CI-005**: While a version is open, a person reads only their own input values (FR-010).
- **CI-006**: A round never runs more than three attempts in all before a person asks again (FR-021).

## Success Criteria *(mandatory)*

### Measurable Outcomes

Each acceptance criterion MUST be verifiable by a deterministic test or script. Quatilo's own development specs do not require production metrics, launch metrics or rollback metrics.

- **SC-001**: The end-to-end test runs the `idea` flow from `quatilo up` to `flow-run.finished` through the real queue and Runner, and finds, in order, `flow-run.started`, `version.recorded`, `version.approved`, `step.finished` for the form, `version.recorded` twice for the AI step with a revision request between, then `version.approved`, `step.finished` and `flow-run.finished`.
- **SC-002**: For the rule, fast tests cover each scenario of User Story 2, including a person with two roles, a non-counted reaction and a changed reaction.
- **SC-003**: The result checks refuse each kind of mismatch listed in FR-019, one test each, and accept an added catalog field.
- **SC-004**: With the test playing the Runner on the real queue, a round with three invalid results ends in `round.failed` after exactly three attempts, and a round with a failed attempt and then a valid result records exactly one version.
- **SC-005**: As the components' user, inserting `version.approved` fails; as Studio's user with a component actor it fails; with a person actor it succeeds.
- **SC-006**: Every write on a finished step, a stale version or while a round writes is refused, one test each, and nothing is stored.
- **SC-007**: Two people's inputs on the same version are each visible only to their owner while it is open, and to both in the history after a new version.
- **SC-008**: No API response in the test suite contains `sha256:`.
- **SC-009**: `bun run check` passes, with the paid request count of the full check at or under its ceiling.

## Assumptions

- The page's catalog example names the value's prop (`value: value`) but not its type; the value prop is declared among the component's props with its type, and the page's example gains that line.
- `teams/` and Studio's options use the formats in this feature's `contracts/workspace.md`; docs/product/workspace.md keeps calling its examples illustrations.
- Flows on an existing artifact, which Releases places in the Foundation, are in this delivery because the page's API includes them and the `change` flow runs on the idea's artifact; Releases and Build status move them.
- The content store's SQL and adapter move from `apps/runner` to a shared package, as spec 005 deferred "until Studio needs to read content"; docs/architecture/decisions.md's Repository entry lists it.
- Each input version of a round is named after its flow run's place on the artifact, its step and its number, such as `r1-shape-2`, so names stay unique in one request.
- A session token lasts seven days; the password hash is a standard memory-hard hash.
- `quatilo up` stops the PostgreSQL container on exit and keeps its data in a Docker volume; tests start it on a free port with their own data.
- A required read-only field needs a skill to fill it: flow validation refuses one in a step without a start skill, since version 1 of such a step comes from the declared fields and would hold it empty (the page: a required read-only field without a value refuses the version).
