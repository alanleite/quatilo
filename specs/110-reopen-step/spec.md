# Feature Specification: Reopen a finished step, and readable pull requests

**Feature Directory**: `specs/110-reopen-step`

**Created**: 2026-12-16

**Status**: Implemented

**Input**: Epic [#24](https://github.com/alanleite/quatilo/issues/24), approved by the maintainer. The lead relayed these decisions (translated from Portuguese): everything in the issue; in particular, reopen any finished step of the newest flow run and invalidate the steps after it, with the same approval rule; history is never edited (a new flow run starts from the step, and the earlier one is kept as superseded); a merged pull request freezes the artifact; an open pull request is closed with a comment and its remote branch is deleted; a running execution refuses the reopening and nothing is cancelled; the title prefix comes from the tags and is declared in the workspace. The lead asked to choose the YAML keys, API fields and facts by the existing patterns and explain them.

## Clarifications

Decided in this session under the lead's delegation, following existing patterns. None of them reopens a maintainer decision.

### Reopening

- Q: Who may reopen? → A: The roles the flow names under `reopen: { roles: [..] }`. This mirrors an execution's `restart: { roles: [..] }`. A flow without `reopen` lets nobody reopen. Like the restart roles, the roles are read from the workspace's flow file as it is now, not from the run's copy: who may act is read live, as roles are. The run's copy keeps the steps and rules, so people approve again under the rule they approved before.
- Q: The reason? → A: Required: 1 to 10,000 characters after trimming, the limit of a restart note.
- Q: Which steps? → A: A finished step of the artifact's newest flow run (the highest ordinal), whether that run is finished or still running. A superseded run, or a run of another flow that is not the newest, cannot be reopened.
- Q: When is a reopening refused, and in what order? → A: The artifact is archived (`artifact-archived`); the run is not the newest (`flow-run-not-newest`); the step is not finished (`step-not-finished`); a pull request of the artifact merged (`artifact-frozen`); an execution holds the artifact (`execution-run-going`); the person holds no reopen role (`role-required`).
- Q: What counts as an execution holding the artifact? → A: What already prevents archiving, minus Studio's own rounds. That is an execution run started and not yet finished, cancelled or resolved, so a run stopped for a person also holds it. It also covers a fact the Orchestrator has not read yet that may start or restart one: `flow-run.finished`, `execution-run.restart-requested` or `execution-run.resolution-requested`. Studio checks this with the artifact's row locked. The Orchestrator holds that row while it starts a run. So no execution can start from the reopened run's end in between.
- Q: Frozen? → A: Any `pull-request.merged` fact on the artifact freezes it for reopening. Nothing else changes for a frozen artifact.
- Q: The new flow run? → A: It has the next ordinal and the reopened run's copy of the flow. Its `startedBy` is the person who reopened, and it records where it came from (`reopened`: the run, the step, the reason). The reopened run's state becomes `superseded`. The artifact's current flow run becomes the new one.
- Q: How do the earlier steps carry over? → A: The new run copies every version of the reopened run, with each version's inputs, comments and reactions. History is never edited, only copied. The steps before the reopened one are finished in the new run, on the same approved version. The reopened step and every later step wait, with their last version kept as the step's current version. So the next version continues the numbering: version 3 of a plan reopened after version 2.
- Q: The next round? → A: The reopened step starts at once. Each later step starts when the step before it finishes, as always. A step with a revision skill and an earlier version starts with a revision round from that version. Otherwise it starts as the flow declares: a start round, or a version from its declared fields. Every round of the new run receives `reopened` in its request: the reopened step, the reason, who reopened and the superseded run. Its history holds the earlier versions with their comments and reactions, and its finished steps hold the new upstream versions.
- Q: Facts? → A:
  - `step.reopened` v1: the person is the actor. The envelope names the reopened run and the step's approved version. The payload has `step`, `number`, `reason`, `roles` and `newFlowRun`.
  - `version.approval-lost` v1: the component `studio` is the actor. There is one for the reopened step and one for every later step that was finished. The envelope names the superseded run and the version. The payload has `step`, `number`, `reopenedStep` and `approvals`, the counted approvers with their roles.
  - The new run's `flow-run.started` follows them, then its first round or version.
  - New approvals are ordinary `version.approved` facts in the new run.
  - Activity shows `step.reopened` without its reason, as it shows a restart request without its note. The artifact read shows the reason on the new run.
- Q: Writes on a superseded run? → A: Refused with `flow-run-superseded`: inputs, comments, reactions and asking again. A round result that arrives for a superseded run is marked invalid and records nothing.
- Q: Requirements and the list? → A: A superseded run is not finished. A flow whose newest run is running is not finished on the artifact. The list's `finishedFlowRuns` and `finishedFlow` count only `finished` runs. The summary's `flowRun` is the newest run.
- Q: API? → A:
  - `POST /flow-runs/{id}/steps/{step}/reopen` with `{ "reason": "…" }` answers 201 with `{ artifact, flowRun }`, where `flowRun` is the new run. It sits beside `…/retry` and `…/reactions`.
  - `GET /artifacts/{id}`: each flow run adds `state: superseded`, `reopened` (null or `{ flowRun, step, reason, by, at }`) and `supersededBy` (null or a run id). Each finished step of the newest run carries `reopen: { canReopen: true }` or `{ canReopen: false, reason: { code, message } }`, as an execution run carries `canRestart`.
  - `GET /flow-runs/{id}/steps/{step}` returns the same `reopen` and lists `reopen` among its `actions` when it is allowed.
  - Statuses: 400 for a bad body, 403 `role-required`, 404 `not-found`, 409 for the others.

### The Orchestrator after a reopening

- Q: Who closes the pull request? → A: The Orchestrator, which already owns pull request state and merging. It reacts to `step.reopened` as a built-in fact, as it does to `execution-run.restart-requested`. For each service of the workspace, it does three things:
  - It finds the open pull request from the artifact's branch to the base.
  - It comments with a link to the reopened step, then closes the pull request.
  - It deletes the artifact's branch.

  Each closed pull request records `pull-request.closed` v1 with the artifact's latest execution run, `branchDeleted` and `causedBy` set to the `step.reopened` fact.
- Q: What does the comment say? → A: Who reopened which step of which flow, and the link to the step in Studio. The reason stays in Studio, behind the link, as a restart note stays out of activity.
- Q: Failures? → A: The code host is called inside the fact's transaction, with each request's time limit. A failure is a line for the operator and never stops the fact reader. Code stays correct anyway, for two reasons:
  - An execution run started by the end of a flow run that a reopening started prepares its first session step from scratch, as a run again does.
  - Every dispatch checks the approvals again.
- Q: Approvals? → A: A `version.approval-lost` cancels every earlier `step.finished` of the same flow and step. So the versions a session receives are the new run's approvals and the approvals carried over from before the reopened step. The rollout selection uses the same rule.
- Q: GitHub permissions? → A: Closing a pull request and commenting on it need Pull requests read and write, which opening one already needs. Deleting the branch needs Contents read and write, which pushing to it already needs. The Runner and the Orchestrator use the same GitHub App, so no new permission is needed.

### Readable pull requests

- Q: Title? → A: The artifact's title, with an optional prefix and a space. The prefix comes from `pullRequest: { titlePrefixes: { <tag>: <prefix> } }` in the execution file. The execution is what opens pull requests, and the setting sits beside its `restart` and `merge`. Of the artifact's tags, which are sorted, the first one with a prefix wins. A prefix is one line of 1 to 32 characters. An artifact without a title is named `Artifact <id>`. The title is cut to 256 characters.
- Q: Where does the Orchestrator learn the title? → A: `flow-run.finished` v1 gains an optional `title`: the artifact's title when the run finished, null when it has none. Like `step.finished`'s `files`, it is absent on older facts. A later `artifact.title-changed` replaces it. The tags come from the last `artifact.tags-changed`.
- Q: Squash commit? → A: When the service's merge method is `squash`, the Orchestrator sets the commit title to the pull request's title and number, `<title> (#<n>)`. GitHub's default would take a single commit's own message.
- Q: Description? → A: The work item's `code` gains `pullRequest: { title, links, footer }`, composed by the Orchestrator:
  - `links`: Markdown links to the artifact and to every approved version the session received, under the Studio web app's address.
  - `footer`: the execution run's id, the step and its attempt.

  The Runner builds the description from four parts, in order: the session's summary, the links, the session's checks, and the footer. The session writes `pull-request.json` in its output folder: `{ "summary": "…", "checks": ["…"] }`. A missing or invalid file gives a line saying the session wrote no summary.
- Q: Updating an existing pull request? → A: When the Runner finds an open pull request and the session wrote a valid `pull-request.json`, it sets the title and description again. So the validation step's checks replace the implementation's. A session that wrote none leaves an existing pull request as it is. A new pull request always gets the title and a description.
- Q: The Studio web app's address? → A: `QUATILO_STUDIO_WEB_URL` in the workspace's `.env`, read by the Orchestrator. Each Quatilo environment has its own address, and `.env` already holds the GitHub App's settings. Links follow the Studio web app's routes: `#/artifacts/<id>` and `#/flow-runs/<run>/steps/<step>/versions/<n>`. Without the setting, the links section names the artifact and the versions as plain text.

### Example workspace

- `change` and `fix` declare `reopen: { roles: [engineering] }`.
- `change` adds `tags: [feature]`.
- `implement` declares `pullRequest: { titlePrefixes: { feature: "feat:", hotfix: "fix:" } }`.
- The `implement-plan` and `validate-change` skills write `pull-request.json`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Reopen a step (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a finished change flow run with spec and plan approved, **When** an engineer reopens the plan with a reason:
   - a new run starts from the plan, with the spec finished on version 1;
   - a revision round writes the plan's next version, with `reopened` in its request;
   - the old run is superseded;
   - one `step.reopened` and one `version.approval-lost` are recorded.
2. **Given** the same run, **When** the spec, a middle step, is reopened:
   - the spec and the plan both lose their approval;
   - the spec gets a revision round;
   - when the spec finishes, the plan's revision round receives the new spec and its own earlier version;
   - each step needs its rule again, with the same minimum and roles.
3. **Given** a running flow run whose first step finished, **When** that step is reopened, **Then** the running run is superseded and a late round result for it records nothing.
4. **Given** the reopened run, **When** anyone writes on it, **Then** Studio refuses with `flow-run-superseded`.
5. **Given** a merged pull request, a running or stopped execution, an unread `flow-run.finished`, a person without a reopen role, a run that is not the newest, an unfinished step or an archived artifact, **When** someone reopens, **Then** Studio refuses with the reason, and the artifact read says the same.

### User Story 2 - The Orchestrator cleans up (Priority: P1)

1. **Given** an open pull request of the artifact, **When** a step is reopened:
   - the Orchestrator comments with the link and closes the pull request;
   - it deletes the branch;
   - it records `pull-request.closed`.
2. **Given** a reopened run that finishes:
   - its execution run prepares its first step from scratch;
   - it receives the new approvals and the carried ones, never the lost ones.

### User Story 3 - Readable pull requests (Priority: P1)

1. **Given** an artifact titled "Payment fails on Safari" with the tag `hotfix` and the prefix `fix:`, **Then** the pull request is titled `fix: Payment fails on Safari`, and a squash merge uses that title.
2. **Given** a session that wrote `pull-request.json`, **Then** the description has the summary, the links to the artifact and approved versions, the checks and the footer with the execution run and attempt.

### User Story 4 - The reference client (Priority: P2)

1. The step page offers Reopen on a finished step of the newest run, with a reason field, or says why not.
2. The artifact and its activity show the superseded run, who reopened, the reason, the lost approvals and the new approvals.

## Requirements *(mandatory)*

The clarifications above are the requirements. Docs: Product (Concepts, Workspace), Architecture (Studio, Orchestrator, Runner, Runs, Build your own app), Status (Build status), `apps/studio/openapi.yaml`, and the workspace and fact contracts.
