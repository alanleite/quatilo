---
pageClass: entries-page orchestrator-page
---

# Orchestrator

How the Orchestrator works: what starts it, how it runs an execution, how code moves across a change's repositories, how it merges, how people ask it to run again, the secrets and metrics it uses, and the rules it keeps. What a company writes in its executions and services is in [Workspace](/product/workspace#executions), and the words people use in [Concepts](/product/concepts#orchestrator).

## What it does

The Orchestrator takes a change from an approved plan to production, and judges it by its impact, never by reading its code; [Why Quatilo](/product/why) describes when people review a critical change. It isolates the change on its own branch, validates it with the steps the company declares, merges it, and later deploys it to staging, takes it to production behind a feature flag, measures it and rolls it back when needed. When the code comes out wrong, engineers fix the harness, such as a skill, an execution, a test or a metric, and never the generated code.

**Nobody calls it**\
The Orchestrator only reacts to facts, through the [listeners](#listeners) in the workspace. No component, client or person calls it: Studio records what people ask for as facts, and the Orchestrator reads them, as [Communication](/architecture/communication) describes. Its archive-state check is in [Decisions](/architecture/decisions#decided).

**Only approved work runs**\
It executes only a version that finished by its step's rule, with every counted reaction an approval, and checks it again when it dispatches each step, as [Studio](/architecture/studio#reactions-and-approvals) describes. A `version.approval-lost` cancels every earlier `step.finished` of the same flow and step, so after a [reopening](/architecture/studio#reopening-a-step) a session receives the approvals of the new run and those carried over from before the reopened step, never the lost ones.

**It never receives code**\
Code travels only by Git. The Orchestrator considers only what is on the artifact's branch of each repository, through the code host, and never downloads, stores or passes code.

**Plugins**\
It loads the company's capability plugins; Studio's extension is described in [Studio](/architecture/studio#extension).

## The parts

**Listener**\
A workspace file that names a fact and what to start when it happens, such as running the execution `implement` on an artifact when the flow that plans the implementation finishes on it.

**Execution**\
A declarative flow of steps in the workspace's `executions/` folder, with no people in the middle. It also names the roles whose holders may ask to run it again. An execution's steps are not a flow's steps: they finish by themselves, by their result, and no person approves them; people approved the plan the execution implements.

**Execution run**\
One run of an execution on an artifact. It keeps the execution version it started with, works on the artifact's branch in every repository, and runs one step at a time.

**Session step**\
An AI agent session with a skill and its context limit, run by a Runner, on the workspace's default model and thinking unless the step names others, with the workspace's fallback and optional [session image](/architecture/runner#rules-it-keeps); the Orchestrator resolves them with the same rule as Studio, from [`models.yaml`](/product/workspace#what-each-folder-configures). The first step of an execution usually runs the implementation plan, and its skill may test its own work.

**Validation step**\
A later step that validates what is on the branch: an AI session on a Runner, in its own container, that runs the project's own test and validation skill. When it passes, the code is validated. The checks a repository runs on its pull request, such as its CI, are a complement the code host adds, which the Orchestrator watches at the [merge](#merge); the intent is to need fewer of them over time. Every step that touches code is an AI session on a Runner, so the Runner runs no other kind of work and the Orchestrator never needs the code.

**Outcome**\
A small file every session step writes when it ends, among its output files, saying how the step ended. The Runner treats it as one more output file; the Orchestrator reads it, as [How a step ends](#how-a-step-ends) describes. It is not the Runner's own outcome of the run, such as `succeeded`, which only says that the session finished without error.

**Back to an earlier step**\
A failing validation, or a merge that meets a conflict or a failing check, goes back by itself to the step it names, carrying what failed, up to a limit, such as `onFail: { backTo: implement, max: 3 }`. Every return to a step counts in that step's one limit, whichever step sent it back. Past the limit the execution run is cancelled and shows what failed. See [Two ways to recover](#two-ways-to-recover).

**Service**\
A workspace file about one thing the company runs: its repository, the services it depends on, the metrics it always has and its environments. Every repository the Orchestrator and the Runners touch is declared by a service.

**Artifact's branch**\
One branch per artifact, named with a prefix and the artifact's id, with the same name in every repository. Every step of every execution run on the artifact works on it.

## Listeners

```yaml
# Illustration: the format is not decided.
version: 1
on: flow-run.finished
flow: plan
do:
  - execute: implement
```

**Facts in, a start out**\
The Orchestrator reads the facts each listener names, in order, from the position it stored, and starts what the listener declares on the same artifact. It stores its position in the same transaction as what it started, so a fact read again starts nothing twice.

**What a listener starts**\
An execution run on the artifact. Listeners that start a flow or run a script are part of the same mechanism, read the same way.

## An execution, step by step

```mermaid
flowchart LR
  start(["Listener starts it"]) --> impl["<b>implement</b><br/><small>session step</small>"]
  impl --> validate["<b>validate</b><br/><small>session step with the<br/>project's test skill</small>"]
  validate -->|passes| merge["<b>merge</b><br/><small>waits for the pull<br/>requests' checks</small>"]
  validate -->|fails, within its limit| impl
  merge -->|conflict or failing check,<br/>within the limit| impl
  validate -->|fails past its limit| stopped["<b>Cancelled</b><br/><small>shows what failed</small>"]
  merge --> done(["Merged"])
```

The steps and their names are an example: each company declares its own.

```yaml
# Illustration: the format is not decided.
version: 1
id: implement
name: Implement the approved plan
restart:
  roles: [engineering]
steps:
  - id: implement
    session:
      skill: implement-plan
      thinking: high
      contextLimit: 200000
  - id: validate
    session:
      skill: run-project-tests
      model: provider/model-b
      contextLimit: 100000
    onFail: { backTo: implement, max: 3 }
  - id: merge
    merge: {}
    onFail: { backTo: implement }
```

**What a session step receives**\
The skill and its limits, the final versions of the artifact's finished flow steps, such as its spec and its plan, by path and hash, the files from earlier session steps of this execution run, and every declared repository on the artifact's branch. On a step that runs again after a failing validation or a merge, also what failed. In an execution run started by a request to run it again, also the notes of every such request on the artifact, in order, as [Running again](#running-again) describes.

The execution copy also preserves any declared [preview ports](/architecture/runner#session-previews), and the work item carries them to the Runner.

**Session variable names**\
When the Orchestrator loads an execution for use, it validates its variable declarations and their presence in the current environment's vault. A session step inherits the execution's list only when it declares no list of its own; a declared list replaces it, including an empty list. The execution copy preserves names, not values. The work item carries only the resulting names; the Runner resolves their current values before the session starts, as [Runner](/architecture/runner#session-variables) describes.

**Files throughout an execution run**\
The Orchestrator keeps the path, hash and size of every output file in a successfully completed session work item, regardless of the step's outcome. It passes all files from earlier step starts in the same execution run to each later session, including a step reached again by a return. The Runner mounts them read-only under `/run/versions/execution/<step>/<start>/<path>`: `<step>` is the step id, `<start>` is its start's ordinal among all step starts in this execution run, beginning at 1, and `<path>` is the original output path. A return gets a new start ordinal, so files with the same path do not overwrite earlier ones. The `execution` name cannot collide with the approved versions, whose names contain a hyphen between flow and step. The first session has no earlier files.

The Orchestrator treats these as files, not reports, screenshots or logs; the workspace skills decide what to read and what to do when a file is absent. `outcome.json` is included like every other output file. A Runner attempt that does not succeed contributes no files. Cancelling and starting another execution creates a new run with no files from the earlier one, whether its branch starts from scratch or continues. This does not delete the earlier run's stored content.

There is no limit on the number or total size of these files. A long execution or large files can increase storage, work-item size, transfer time and disk use, and can prevent a later session from starting if resources run out.

**One step at a time**\
The Orchestrator asks for each step through the work queue, as a `session.run` work item for a session step, and starts the next one only when the previous one ended. A step that changed nothing passes the branch on as it was.

**Retries of a step**\
A session that fails, such as on a timeout, is tried again by the queue, as for any work item; see [Communication](/architecture/communication#work). Going back to a step, after a failing validation or a merge, is a separate count: that step's limit, as [Back to an earlier step](#the-parts) says.

## How a step ends

A session does not only fail: it may end and still not finish, because a decision is missing, or end without error with a result that is not the one expected. So every session step, not only a validation, ends by writing its outcome.

| Outcome | What it says | What the Orchestrator does |
| ------- | ------------ | -------------------------- |
| Done | The step finished | Goes on to the next step |
| Failed | The step did not reach its result, and why | Follows the step's `onFail`, carrying the reason; past its limit, or with no `onFail`, the execution run is cancelled and shows the reason |
| Needs | The session ended but cannot finish without something it names: a decision, an input or a change to the plan | Cancels the execution run, and shows what the session needs on the artifact |

**Unknown is not success**\
A missing or malformed outcome file counts as a failure, even when the session ended without error.

**The Runner stays generic**\
For the Runner, the outcome is one more output file, which it neither reads nor judges, as [Runner](/architecture/runner#the-result) describes for every file. Only the Orchestrator interprets it.

## Two ways to recover

**1. The native retry, between one step and another**\
A validation that fails, or a merge that meets a conflict or a failing check, goes back to the step the execution names, carrying what failed, within that step's limit. It belongs to the relation between one step and another. Nothing is discarded: the branch keeps what the earlier steps pushed, and the step that runs again builds on it.

**2. Cancelling, when things go wrong**\
The execution run is cancelled when a step's outcome is needs, when a retry's limit is exhausted, or when a person decides so. It does not pause, take an answer or resume. People then act in one of two ways: someone goes back to the flow that started the implementation and adds the missing context, or engineering improves the harness. Either way, a person [runs the execution again](#running-again), by default from scratch: what was implemented is discarded and the run starts clean from `main`.

**Cancelling is the common case while a company learns**\
While a company is still learning its harness, cancelling and running again from scratch is expected to be the most used of the two.

## Code across repositories

A change usually touches several repositories, chosen by the plan or found during implementation. The session container uses no Git and does not receive the Runner's Git credential: the Runner does all the Git work outside it. [Runs](/architecture/runs) describes one run step by step.

```mermaid
sequenceDiagram
  participant O as Orchestrator
  participant R as Runner
  participant G as Git and the code host
  participant C as Session container
  O->>R: work: run the step on the artifact's branch
  R->>G: prepares every declared repository on the branch
  R->>C: starts the session, with no Git or Runner Git credential
  C-->>R: session ends, files edited
  R->>G: commits and pushes each changed repository, opens its pull request
  R-->>O: the attempt's end, with each repository's new commit
```

**Prepared before each step**\
Before a step, the Runner prepares every repository the services declare on the artifact's branch, which the work item names; the Runner reads the repositories from its own workspace. Where the branch does not exist yet, it starts from the service's base branch. When the work item asks, the Runner first brings the base branch into the artifact's branch, leaving conflicts marked, or starts again from the base branch for a run from scratch, as [Runner](/architecture/runner#code-sessions) describes.

**Only files change in the session**\
The session edits files in the repositories and nothing else: it sees each repository's files, with no Git history.

**Committed and pushed after the step**\
After the step, the Runner, outside the container, sees what changed in each repository, makes one commit per step in each repository that changed, pushes only to the artifact's branch and only where something changed, and opens that repository's pull request when it has none. The work item names the pull request's title, the links to the approved work and its footer, as [Merge](#merge) describes under "Pull requests that read well".

**A push only on the head it prepared**\
A push is accepted only if the remote head of the artifact's branch is still the one the Runner prepared for that attempt; otherwise the attempt fails. So an attempt that is no longer current never pushes over a newer one.

## Merge

**A declared step**\
Merging is a generic `merge` step that the execution declares, like any other step, so a deploy and gates can sit around it. It waits until the artifact's pull requests are ready and merges them in the order of the dependencies between their services.

**When every pull request is ready**\
The Orchestrator watches the artifact's pull requests through the code host. When all of them are ready, mergeable and with their checks green, it merges them in the order of the dependencies between their services, a service before those that depend on it. These checks, such as the repository's CI, complement the execution's validation step: the Orchestrator watches them and runs no session to validate the change again. The intent is to need fewer of them over time.

**No checks configured**\
A repository that runs no checks on its pull requests is in a known state, not missing a signal: its pull request is ready once it is mergeable. The execution's validation step is the main gate, and the checks a repository adds are a complement to need less of. A check that exists and has not reported, such as one still running or one the repository's rules require, holds the merge.

On GitHub the Orchestrator reads the pull request's aggregate merge state and commit statuses, not individual check runs. A ready aggregate and passing statuses permit a merge attempt; a failed status follows the failing-check path. An unstable or unknown aggregate holds until it changes or the wait times out, since it does not identify an individual failed check. GitHub's branch rules enforce required checks at merge.

**Behind its base branch**\
When a pull request is only behind its base branch, with no conflict, and the code host offers to update it, the Orchestrator updates it through the code host and waits for its checks again. No session is involved.

**A conflict or a failing check**\
A real conflict or an observed failing status goes back to the step the merge step names, usually the implementation, as a retry that counts in that step's limit. For a conflict, the assumption is that the Runner updates the artifact's branch with `main` before the session, the conflicting files arrive with their conflict marked, the session resolves them by editing, and the Runner commits as always, since the container has no Git; this is not yet decided.

**A partial merge**\
When one repository merged and another cannot, the merge step retries within the limit; if it still cannot, the execution run stops with a pending request and its reason in Studio. A person holding a restart role resolves the situation at the code host and records a note in Studio; the Orchestrator checks the request and acknowledges its release or rejects it without retrying the merge. Nothing reverts the merged repository automatically: with no deploy yet, nothing of it is live.

**The code host behind a port**\
Pull requests, their state, updating a branch and merging go through one port, the code host. GitHub is its first adapter; other code hosts come later as plugins.

**The GitHub App identity**\
The [Runner](/architecture/runner#code-sessions) prepares branches, pushes and opens pull requests; the Orchestrator reads their state, updates branches and merges. Each independently obtains and renews an installation token for the company's GitHub App. The Orchestrator reads `QUATILO_GITHUB_APP_ID`, `QUATILO_GITHUB_INSTALLATION_ID` and `QUATILO_GITHUB_PRIVATE_KEY_FILE` from the workspace's unmounted `.env`; the private key stays in a local file outside the workspace and the Quatilo repository. The operator also keeps it outside any folder mounted by a session on that machine. One installation covers the component's repositories. The company can instead explicitly configure `QUATILO_GITHUB_TOKEN` as a fine-grained token; incomplete or mixed settings fail, with no automatic fallback. No agent session holds the key or token.

**Reviews required by the repository**\
The Orchestrator reads GitHub's `reviewDecision` for the observed pull request head and pauses its merge timeout while the decision is `REVIEW_REQUIRED` or `CHANGES_REQUESTED`. The artifact shows the pull request and the wait. After the required reviews, the remaining timeout resumes for other blockers; when all conditions pass, the Orchestrator merges. A repository with no review requirement needs no person in the middle. The code-host review is distinct from a Quatilo approval, which is always a person's on a version. [Workspace](/product/workspace#what-each-folder-configures) describes how the company requires a GitHub review.

**Pull requests that read well**\
For every session step on the artifact's branch, the Orchestrator composes what the Runner needs to title and describe the pull requests:

- **The title**: the artifact's title, from the last `flow-run.finished` or a later `artifact.title-changed`, or `Artifact <id>` without one. An execution's `pullRequest.titlePrefixes` maps tags to a prefix, and of the artifact's sorted tags, from its last `artifact.tags-changed`, the first one with a prefix goes before the title. The title is cut to 256 characters.
- **The links**: Markdown links to the artifact and to each approved version the session receives, under the Studio web app's address `QUATILO_STUDIO_WEB_URL` in the workspace's `.env`, or the same lines without links when it is not set.
- **The footer**: the execution run, the step and the step's attempt.

The [Runner](/architecture/runner#code-sessions) puts the session's summary before the links and its checks after them. When a service merges by squash, the Orchestrator gives GitHub the pull request's title and number as the commit's title.

**After a reopening**\
The Orchestrator reacts to Studio's `step.reopened` by itself, as it does to a request to run again. From the artifact's latest execution run, it takes the branch, and for each service of the workspace it finds the open pull request from that branch to the base. It comments with who reopened which step of which flow and a link to the step, then closes the pull request, without the reason, which stays in Studio. It then deletes the branch. It records `pull-request.closed` for each pull request it closed, with whether it deleted the branch, caused by the `step.reopened`. A failure at the code host is a line for the operator, and the Orchestrator goes on reading facts. When the run that reopening started finishes, the execution run it starts prepares its first session step from scratch, so no code of the earlier implementation reaches it even when the branch was not deleted. Closing a pull request and commenting on it need the same pull request permission as opening one, and deleting the branch the same contents permission as pushing to it.

**Merged or closed outside Quatilo**\
The Orchestrator follows every pull request an execution run's sessions opened, from the Runner's `run.pull-request-ready` for each of its work items, until it is merged or closed. A fact reader of its own reads them from the log's first fact, so the follow also covers pull requests reported before it existed, also when the execution declares no merge step and its run finishes with the pull request open. While a run of the artifact is going or in its merge step, the pull requests are that run's; otherwise, at every pass of the merge watcher, it reads each followed pull request through the code host, one read each, and one more when it finds one closed, to learn who closed it. A pull request a person merged on the code host becomes `pull-request.merged` with `outside`: who merged it, by their login on the code host, and when, each null when the code host does not say. One closed without a merge becomes `pull-request.closed-outside`, with who closed it and when. Any merge or close recorded after the pull request's last report ends the follow, the merge step's and a reopening's included, and the follow reads the artifact's facts before recording one, so no merge or close is recorded twice. A merged pull request freezes the artifact, as [Studio](/architecture/studio#reopening-a-step) describes; a closed one does not. A code host that does not answer, or a service the workspace no longer declares, is a line for the operator, and the next pass reads again. The follow uses no webhook and no permission beyond reading pull requests.

**An explicit merge method**\
When a service selects a method, the Orchestrator keeps it with the pull request for that execution. The Orchestrator's GitHub credential needs access to the repository's merge settings and the target branch's active rules. At merge, the adapter reads both and confirms that the pull request still targets the intended base at the observed head. It uses only the configured method and records a refusal if it cannot verify that the host allows it. GitHub rechecks its own rules when it receives the merge request for that head.

## Running again

**Visible on the artifact**\
Each execution run shows on its artifact in the Studio app, with its steps and what failed, and everyone who sees the artifact sees it.

**Who may ask**\
Only people holding one of the roles the execution names under `restart` may ask to run it again, in one of two ways:

- From scratch, the default: the branch's changes are discarded and the execution starts again, clean, from `main`.
- Continuing, the other option: the execution starts again from what the branch holds.

**A note with what was missing**\
The person asking may write in the request the missing context or the decision the earlier run lacked. Studio records the note with the request, with who asked and when, and the Orchestrator hands it to the session as input. When there have been several requests to run the execution again, the session receives the notes of all of them, in order. The note does not change the approved plan: a finished Studio step never changes, so changing the plan itself waits for the later capability of editing a finished step, which [Studio](/architecture/studio#known-limits) lists.

**A fact, then a reaction**\
Studio checks the person's roles and records the request as a fact, with who asked, when, which way and its note. The Orchestrator reads it and starts the new execution run; Studio never calls it.

**From scratch, as delivered**\
Studio offers to run again an execution run that finished or was cancelled, whatever its outcome, never one that is going, and only while no run of the artifact is going or stopped for a person; a stopped run, whose pull requests may have partly merged, waits for that person. Its request is the fact `execution-run.restart-requested`, with the person, the roles they held, the run, the way and the note. The Orchestrator checks it again: the run must be the artifact's, the person must have held one of the roles the execution names under `restart` in the workspace now, and no run may hold the artifact; otherwise it starts nothing and reports why. It then starts a new execution run with a new id, on the same artifact and flow run, from the execution as the workspace holds it now and the same approved versions, which every dispatch still checks. Its `execution-run.started` names the cause, the run asked about and who asked. Its first session step prepares the branch from scratch, from the base, so it reuses none of the earlier run's files or code; its later steps continue it. The earlier run stays as it was. Continuing is part of the design and not delivered yet: Studio refuses it.

## Scripts

**Direction only**\
Company-specific execution scripts run in the Orchestrator, never on a Runner. How they work is a later conversation and not designed yet. Capability plugins have the separate contracts below.

## Capability plugins

The workspace selects installed packages in `plugins/plugins.yaml`, one tool per configured capability. One package may implement multiple contracts, and the workspace may select it for each of those capabilities. The Orchestrator loads them from its workspace's `node_modules`, checks their capability and exact contract version at startup and refuses a missing or incompatible package. It reads the registry once at startup; changing it takes a restart. The contracts cover deployment, feature flags, experiments, metrics and alerts; observations carry stable names and times, and actions carry operation identifiers for reconciliation.

```yaml
version: 1
plugins:
  - capability: metrics
    package: example-company-metrics
    version: 1
    variables: [METRICS_TOKEN]
    timeoutMs: 2000
```

The package's `package.json` names its `quatilo.capability`, `quatilo.version`, `quatilo.variables` and `quatilo.entry`. The declared variable names must match the workspace entry. Its entry exports a default function that receives one request and returns one response in the versioned envelope. The host checks the manifest in a separate invocation before accepting calls. A missing registry selects no providers.

The loader validates declared names and their presence in the Quatilo environment's vault before accepting a provider. Before each invocation the Orchestrator resolves the current values and records the delivery without values; an unavailable vault, missing or unreadable value, or failed audit blocks the invocation with a clear diagnostic. Each invocation runs in a separate process with a clean environment containing only its declared variables. The company chooses and trusts its plugin code: process separation does not isolate files or network, so a plugin can read files accessible to its operating-system user, including the workspace secrets file, the Orchestrator's database credentials and master key. A compromised plugin with that access can read other vault values, not only those declared, and may alter them if it also reaches Studio's database credentials. Inputs and outputs are validated, and a timeout or invalid or uncertain answer holds, never succeeds. Unknown effects are checked before retrying. The Orchestrator, not the plugin, decides what to do; its facts preserve observations and actions for replay.

**Deploy simulation**\
The deploy contract names a service, environment, version and operation for deployment, rollback and observation. A rollback names its target version explicitly. The disk simulation and offline service mock each keep independent operation records outside the workspace; neither deploys a real service. Repeating an identical operation does not add an effect, and reusing its identifier for another target or action fails. The Orchestrator reconciles an uncertain effect by observing its identifier before retrying. If simulation storage is corrupt, unavailable or locked, the provider fails rather than reporting success.

**Feature flags**\
A flag has a stable name and an environment. Its exposure is a percentage from zero to 100; a flag operation names a requested change with an identifier, and an observation reports what the provider can verify about it. The operator gives the simulator a state folder outside the workspace in `QUATILO_FLAGS_STATE`; the offline service mock uses `QUATILO_FLAGS_MOCK_STATE`. They confirm an operation only while it is current, and report an absent or superseded operation as unknown. Reusing an identifier with different input changes nothing. A lock left by an interrupted write blocks further calls until an operator safely clears it. Both providers are simulations, not application-side flag evaluation.

**Alerts**\
The Orchestrator sends an alert and observes its delivery by alert and operation identifiers. It derives the operation from the alert and a digest of the exact message, so replaying the same message gives the same identifier and a different message cannot be confirmed by observing the original operation. An unknown, missing, late or invalid result holds; an uncertain send is observed before any retry. The provider reports delivery and never decides whether a launch may proceed.

## Secrets

**Script and component secrets**\
The workspace's unversioned `.env` is separate from the session and plugin vault. The Orchestrator gives a script only the variables it declares, never the whole file. AI provider and code-host credentials remain separate, as [Runner](/architecture/runner#rules-it-keeps) and [Merge](#merge) describe.

## Gates and metrics

What is checked comes from three places, and each says one thing:

| Where | What it says | Example |
| ----- | ------------ | ------- |
| The execution | When to check, and what to do with the result | After the deploy to staging, check, and go back or stop on failure |
| The service | What is always checked for that service | Errors, P99 latency |
| The spec | What is checked only for this change | A metric of the change itself |

**A missing signal is not success**\
A check whose signal is missing, late or unknown holds the change and calls a person, as [Guarantees](/product/guarantees) says.

**Metric observations**\
The metrics capability reads a metric by its stable name, service, environment and time window; an empty or reversed window is refused. A protection reading for a group also names its experiment and variant; a service-wide reading has no group. An observation repeats that identity and window and carries a finite value, its source and observation time. Zero is a value, never a substitute for missing data. The Orchestrator validates the response, including the experiment and variant for a group reading, and compares its observation time with the Clock after the response and the caller's maximum age; a missing, not yet available, stale, unknown, invalid or future signal holds, never succeeds. The provider observes; the Orchestrator decides what to do.

**Experiments from the spec**\
The spec declares its product metric and experiment in the approved launch definition described under [Production](#production), so the execution does not hard-code one experiment.

**Experiment observations**\
An experiment has a stable name and ordered, distinct variant names. The experiments capability creates and ends the A/B experiment and returns its result for each group. The provider assigns subjects; Quatilo never draws assignments. Observed configuration must match the approved configuration, and observed variants must belong to it; an unknown result holds. An uncertain configuration operation is reconciled before another configuration of the experiment. Providers return observations, never launch decisions.

`experiments.observeResults` reads the approved product metric for both variants over the same completed window. Its response repeats the experiment, metric, service, environment, variants and window, and supplies the observation time, value, sample count and anomaly results. The Orchestrator verifies them before making the comparison available.

## Production

**Deploy, flags and revert belong to the Orchestrator**\
After the merge, the Orchestrator deploys to staging and checks the service's fixed metrics; it takes the change to production behind a feature flag and measures it. It reaches these tools through [capability plugins](#capability-plugins); the launch run below defines the breach response.

**Approved launch definition**\
The execution implements the code, metric events and flag of the [approved version](/architecture/studio#reactions-and-approvals). It freezes both content hashes and rechecks them before dispatch and merge. Before each merge it asks the workspace's metrics and flags plugins whether every named metric and flag exists. Only fresh answers matching the requested resources and active configuration authorize a merge of the observed head. The execution records the checked intent before calling the code host and reconciles an uncertain answer against that intent.

An unavailable or invalid check holds the execution and records the reason in Studio. A fresh valid check clears that hold while it remains unresolved; the next merge still needs its own valid evidence. An external merge without a matching checked intent holds the execution and cannot authorize a launch. A [resolution recorded in Studio](/architecture/studio#execution-runs-on-an-artifact) closes the execution when the Orchestrator acknowledges the request against the current hold. Resolving a hold does not issue a merge or admit a launch. The company prevents manual merges through code-host rules. After all checked merges, execution completion and launch admission are recorded together. The launch reads the admitted hashes, preserving the version people approved.

**A separate launch run**\
A long-lived launch run starts only after all the change's pull requests merge successfully, separate from the implementation execution. It reads the approved `rollout.json`, creates an experiment through the experiments capability with a fixed split, and verifies the observed configuration. A is the control and sees the original; B is the treatment. The provider assigns subjects. The split stays fixed throughout the minimum observation window. The launch definition gives the window and check interval in minutes, or the window in days and interval in hours. The flags capability turns the flag on or off and changes its percentage; it is used to protect the launch.

Only one launch runs in an area at a time. A launch in hold or waiting for a person keeps its area until it finishes or rolls back. A launch whose area already has a running launch waits in that area's queue, first in, first out; the wait is recorded as a fact. Launches in different areas run together, each with its own independent assignment by the flag tool.

At each scheduled check and at the end of the window, the Orchestrator reads each protection metric through the metrics capability and compares B with A of that same launch's experiment against the metric's approved limit. When B is worse than A beyond the limit, the Orchestrator disables that launch's flag, confirms it is off, and ends and confirms the experiment. It sends and verifies an alert independently of the protective actions. It reconciles uncertain effects before retrying. The deployed service version stays in place; a service-wide deployment reversal requires a person's decision through a pending request in Studio.

The Orchestrator also checks the service-wide metric against the limit declared in the workspace's service. A service-wide breach holds all active launches of that service and calls a person. If a group's comparison also breaches, only that launch's flag and experiment are affected; the other launches remain held for a person. A service-wide breach alone changes no flag or experiment. Missing, late, invalid or anomalous data holds the launch and requests a person, never counts as success. At the end, the experiments capability supplies the A and B results for Studio to show side by side; an incomplete or invalid result holds and requests a person, never decides. A person decides whether to promote the treatment to 100% outside the holdout or disable it, following the approved decision criteria and valid observations; Quatilo does not make an automatic statistical decision.

Protection continues while the split waits for a decision. Before requesting promotion, the Orchestrator checks due protection and re-observes the same product-metric window; a changed result needs a new decision. After it requests full exposure, service-wide checks continue while the flag change and experiment end are confirmed. A service hold pauses an unissued experiment end and keeps ownership until a healthy recheck or a person's disable. Flag-off waits for any uncertain promotion to settle, so a late promotion cannot undo it. The launch releases its area and resources only after it confirms the decided flag state and the experiment end.

Each reading, decision, requested effect and observed result is a fact. Replay reconstructs decisions from recorded facts without repeating effects. See [Studio](/architecture/studio#reactions-and-approvals) for launch visibility and person decisions.

**An irreversible effect is declared**\
Effects that cannot be rolled back, such as a data migration, are declared before launch with who acts if something goes wrong, as [Guarantees](/product/guarantees) says.

**A critical change**\
A critical change is the one case where an engineer evaluates the generated code, such as a change that touches a database migration file. What makes a change critical, and how the engineer's evaluation enters the execution, is not designed yet.

## Facts

**Facts it reads**\
Every fact a listener names, such as Studio's `flow-run.finished`; the Runner's `run.attempt-ended`, to learn how each step ended, and its `run.pull-request-ready`, to follow each pull request; Studio's record of a request to run an execution again; Studio's `step.reopened`; and a person's launch decision.

**Facts it writes**\
An execution run started, each step started and ended with its outcome, a step sent back with what failed, an execution run cancelled with why: what failed, what a step needs, or the person who cancelled it, an execution run stopped for a person after a partial merge, each pull request merged, by its merge step or outside Quatilo, each pull request closed after a reopening or outside Quatilo, and an execution run finished. The execution facts' names and payloads are open. It also records `runner.lost`, as [Communication](/architecture/communication#runners) describes.

`launch.admission-requested` records the completed execution's durable admission. Managed launch activity records queue and phase changes in `launch.progress-changed`, protection in `launch.protection-checked`, product results in `launch.comparison-recorded`, effects in `launch.effect-recorded`, and answers to Studio decisions in `launch.decision-answered`. Studio records `launch.decision-requested` against the current pending request.

## Ports

Each port is a record of functions, with a real adapter and an in-memory fake that pass one contract suite, as [Code structure](/architecture/code#ports-and-adapters) describes.

| Port | What it does | Adapter |
| ---- | ------------ | ------- |
| OrchestratorStore | Keeps execution copies, execution runs, their steps and their state, and the pull requests it follows | PostgreSQL |
| WorkRequests | Enqueues `session.run` inside the Orchestrator's transaction | The work queue in `packages/work-queue` |
| Facts | Reads the facts it follows and the facts of an artifact, and writes its own | The fact log in `packages/fact-log` |
| ContentStore | Reads the outcome file a session step wrote, by hash | PostgreSQL, through `packages/content-store` |
| Workspace | Reads `listeners/`, `executions/`, `services/`, `scripts/` and `.env` | The local folder |
| CodeHost | Reads pull requests, their checks and whether they merged or closed, updates a branch, merges, comments on and closes a pull request, and deletes a branch | GitHub; other code hosts later as plugins |
| CapabilityPlugins | Invokes capability providers and returns their validated results | The separate-process plugin host |
| ExperimentSimulator | Invokes the experiment simulation | The disk-backed experiment simulator |
| AlertDigest | Computes a digest of an alert message for operation identity | SHA-256 |
| Scripts | Runs a workspace script | Not designed yet; it runs in the Orchestrator |
| Clock | Gives the time | The system clock |
| Ids | Gives new identifiers | Random UUIDs |

**What the domain decides**\
The pure domain matches facts to listeners, decides an execution run's next step from the last step's outcome and the limits it declares, a missing or malformed outcome counting as a failure, decides when every pull request is ready and the order of the merges, decides which fact a pull request merged or closed outside Quatilo makes, and decides whether a person may ask to run an execution again. The use cases perform each decision through the ports.

## Rules it keeps

**No calls to other components**\
The Orchestrator never calls Studio or a Runner. It asks for steps through the work queue and learns how they ended from facts.

**It never writes artifacts or approves**\
It records neither an artifact version nor a Quatilo approval; only Studio does.

**It never touches code**\
Code reaches it only as what the artifact's branch holds on the code host. The Runner commits and pushes; the Orchestrator merges.

**Unknown is not success**\
An effect whose outcome is unknown, such as a merge whose answer was lost, is never repeated blindly: the Orchestrator checks what happened through the code host before trying again, and holds with a pending request in Studio when it cannot check.

## Open questions

**Cancelling by a person**\
Who may cancel an execution run, presumably a person holding one of the roles under `restart`, and how Studio records the request.

**The Studio operations**\
The operation of the Studio API that cancels an execution run, and running again by continuing. Showing execution runs on an artifact and asking to run one again from scratch, with its note, are delivered ([Studio](/architecture/studio#running-again-with-a-note)).

**The outcome file's format**\
Its name, its fields and how a step names what it needs.

**Scripts**\
How scripts run in the Orchestrator: their input and output, how each declares its variables, and how an unknown outcome is checked.

**Conflicts**\
Whether the Orchestrator asks the Runner to bring `main` into the artifact's branch before a retry for a conflict, as assumed above; the Runner does it when the work item asks.

**Steps in parallel**\
Whether steps of an execution may run at the same time, now that every step works on the same branch.

**Executions at the same time**\
Whether an artifact may have more than one execution run going, since every run works on the same branch.

**Critical changes**\
What makes a change critical and how an engineer's evaluation enters the execution; a later decision.

**The formats**\
The format of listeners, executions and the `.env` declarations of each script, and the rest of services beyond their repository, base branch and dependencies; the branch prefix and where it is set; the name of the token's variable in `.env`; and the names and payloads of the execution facts and payloads of the launch facts.
