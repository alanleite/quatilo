---
pageClass: entries-page studio-page
---

# Studio

How Studio works: the parts a flow is made of, how a step moves, what it asks the Runner for and records, its API, how it is extended and the rules it keeps. What a company writes in its flows is in [Workspace](/product/workspace#flows), and the words people use in [Concepts](/product/concepts#studio).

## What it does

Quatilo does not decide a company's flow: it gives the tools that make flows possible. Studio runs the flows a company writes in its workspace, each on an artifact, one step after another. In each step, AI writes versions of the step's fields, people fill their inputs, comment and react, and the step finishes when people approve it. Studio asks for every AI session through the work queue, never by calling a Runner, and records everything in PostgreSQL. API clients, such as a company's app and the `quatilo` CLI, reach all of it through the [Studio API](#studio-api).

## The parts

**Artifact**\
An id that everything about one piece of work hangs from: files, versions, inputs, comments and reactions. An artifact lives from an empty start through specs to production and its observation. Several flows run on the same artifact, one flow run at a time, and the Orchestrator's executions use it too. Studio keeps each artifact as a row of its own, with its id, title, who created it and when; that row is where Studio holds the artifact to one flow run at a time. Its title starts null. A flow may name a read-only string field of one step as its source: whenever a version records a nonblank value there, Studio stores it as the title. A person may change the title; after the first person edit, later versions never overwrite it. Studio records each change by a person as a fact with the person and time.

**Tags**\
An artifact carries a set of tags, kept sorted on its row, each once; the format is in [Workspace](/product/workspace#flows), and a flow with any other text as a tag is refused whole when Studio loads it. Studio changes the set only from the flow run's copy of its flow, so a later edit of the flow file changes nothing in a run already going. When a flow run starts, Studio applies the flow's tags right after `flow-run.started`; when a step finishes, it applies the step's tags and then removes the step's removed tags, right after `step.finished` and before the next step starts or the flow run finishes. Each change that alters the set records `artifact.tags-changed`, with Studio as its actor, the flow and, for a step, the step, the tags added and removed, and the whole set after the change, in the transaction of the decision that caused it; a change that leaves the set as it was records nothing. No API operation changes tags, and no person or round can. The list returns each artifact's tags and filters by one tag.

**Archiving an artifact**\
Any signed-in person may archive or unarchive an artifact. An artifact may be archived while a flow run waits for a person, but not while work on it is admitted or running. Once archived, no action changes it until it is unarchived. A stopped execution holds the artifact and prevents archiving. Archiving hides the artifact from the default list and nothing else: its files, versions, inputs, comments, reactions and existing activity remain available, and it can still be read by its id. A late informational fact may appear in activity without changing the archived artifact or stopping the shared activity reader. Studio holds the artifact's row while it archives. The Orchestrator checks its archive state as [Decisions](/architecture/decisions#decided) describes. Studio keeps who archived it and when on the artifact's row, and records each archive and unarchive as a fact with the person and time.

**Flow and flow run**\
A flow is a YAML file in the workspace's `flows/` folder, with an id, an integer version, the ids of the flows it requires, the roles that may reopen its steps, and an ordered list of steps. A flow run is one run of a flow on an artifact; its steps belong to it. A flow run is running, finished, or superseded by a [reopening](#reopening-a-step). Any person with an account may start a flow run, and every signed-in person sees every artifact and flow run.

**Requirements**\
A flow that requires others starts only on an artifact where each of them has a finished flow run, whatever version of that flow it ran; it never starts on a new artifact. A flow without requirements starts on a new artifact or on an existing one. A flow runs once on an artifact, so Studio refuses to start a flow where it already has a flow run, going, finished or superseded; only [reopening a step](#reopening-a-step) starts another run of the same flow. A superseded run is not finished, so a flow whose newest run is going is not finished on the artifact. What an artifact says about its flows, which ran and whether they finished, is read from its flow runs, never stored apart. One decision in the domain says whether a flow can start on an artifact and why not; starting a flow run and reading an artifact both use it, so a client offers only what Studio accepts.

**Step**\
A list of fields, up to two skills and a rule, and optionally the model, thinking and limits of its rounds; a step names a model or a thinking only to change the workspace's default, and its limits only to change Studio's options.

**Field**\
A component of the catalog with its props, and two settings:

- `readOnly: true`: the version holds its value, and everyone sees it. Its value need not be text: a number, or any component the catalog has.
- Not read-only: it is an input, which people fill. Each person sees only their own input while the version is open, so that what one writes does not steer the others, as in a brainstorm; AI reads every input and may use it in what it writes for everyone. Inputs are a tool for collaboration, not for secrecy.
- `required`: an AI-written version without a required read-only value is refused; a skill-free step may leave one unfilled. A person must fill or engage a required input before they can react. It does not mean that everyone must answer.

AI may add fields to a version in a round, read-only or inputs, using only components of the catalog. A field is identified by its name within the step. A field the flow declares is in every version with its component, props and required setting preserved; an input may become read-only. A field AI added may be gone from the next version.

**Comment**\
A person's text on any field of a version, for people to discuss. Every comment shows who wrote it, everyone sees it, and nobody edits or deletes it. AI never answers a comment: it reads them only when it writes a version. A comment may have an [anchor](#anchored-comments) in what the field shows.

**Skills**\
The optional start skill writes the step's first version, and the revision skill writes each new version, whether to process answers or respond to a request for changes. A step without a start skill starts from its declared fields. A step without either skill has no rounds and accepts no revision request.

**Rule**\
A minimum number of people, at least one, and the roles the step requires, from the workspace's `teams/` folder: among the people who reacted, each required role needs someone who holds it, and a person with several roles counts in each. A step that requires engineering, product and analyst with a minimum of two is met by three people, one per role, or by two when one of them holds two of those roles. A rule with no roles counts anyone's reaction; an omitted rule defaults to one person and no roles. A rule that requires a role nobody holds is a mistake in the workspace: Studio does nothing special, and the step waits until someone holds the role.

**Reaction**\
A person's decision on the current version of a step: approve it, or request a revision. Anyone may react, and may change their reaction while the version is open; their last reaction counts. A reaction with the same decision, roles, input snapshot and selection revision as the person's last one on the version changes nothing: Studio answers as for any reaction and records nothing. A reaction from a person without one of the step's roles stays recorded and visible, but it does not count toward the rule and does not hold the step. Each reaction records the roles the person held at that moment and a snapshot of the nonempty values they saved in the version's inputs.

**Round**\
One AI session that writes one version of a step, run by a Runner as one `session.run` work item.

**Version**\
The complete structure of a step's fields at one moment, each with its component, props and, for a read-only field, its value, the files the round wrote and the hashes of the considered artifact files it received. It never changes, and it never depends on the catalog again.

## The catalog

**A file the company owns**\
The catalog is a YAML file in the workspace, which the company edits to add the components its own front end implements. A new workspace starts with an example file holding `text`, `textarea` and `number`; nothing in it is built into Studio.

```yaml
components:
  textarea:
    description: Several lines of free text, such as a problem or a requirement.
    value: value
    props:
      label: { type: string, required: true }
      placeholder: { type: string }
      maxLength: { type: integer }
      value: { type: string }
```

**What each component says**\
A description, so AI knows when to use the component; its props, exactly the props the front end's component receives; and which prop holds the field's value. Prop types are string, integer, number, boolean, a choice among fixed values, and a list of these. A component may instead declare a JSON Schema for its value, including an object or array. Studio validates a supplied value against that schema without knowing the component's meaning; without a schema, the declared value type applies. A missing optional value and clearing an input remain distinct from a supplied value. For a required field, absent, null, an empty string and an empty array are empty; `false`, zero and an empty object are values. A schema may impose stricter rules.

The value schema is copied into each recorded version with the field, including a version opened without a skill. A schema is self-contained: references outside it are refused, so validation never fetches a remote schema or depends on a later catalog. Studio validates AI-written values when recording a version and people's input values against that version's copied schema when saving them. It refuses an invalid catalog or unsupported schema rather than silently accepting values. Catalog entries without a schema remain valid. The company's app maps the component name to code it implements; the catalog is data, not executable code. An app that lacks a component shows its value as data rather than discarding it. Adding a component and its catalog entry does not require a component-specific change to Studio.

**One question only**\
The catalog answers which components are available now to create a version. Studio validates each flow's fields against it when it loads the flow, gives it to every round so AI knows what exists, and validates what each round returns. A version keeps its fields and value validation, so Studio never reads the catalog again for a version it recorded. When a field's component is gone from the catalog, the next round fails its checks, and a person fixes the catalog and asks for the round again. A front end decides how to show such a field in a recorded version.

## Anchored comments

An anchor is an optional JSON object supplied by the field's component to identify a place in what it displays. Its format belongs to the component, not Studio: a mockup can use a position or selector, and a 3D viewer can use a point and camera. Studio stores and returns it unchanged with the comment and includes it in the history given to a revision round. An ordinary field comment has no anchor and remains valid.

The comment always names its flow run, step, current version and field. An anchor may additionally name a file by path outside the opaque object; Studio refuses it unless that file belongs to that exact version, not merely to the artifact's library. Studio checks the anchor is a JSON object and limits its serialized UTF-8 size to 4 KiB, but does not interpret its contents or decide whether the point exists. Authentication, archive, current-version and finished-step checks still apply. The client treats an unrecognized or unresolvable anchor as a visible comment without a pin; it never silently loses the comment or moves it to another version.

## Reviewing HTML

The Studio web app's `mockup` component reads HTML files of the selected version through the version file API, not the artifact library. The app fetches them with its API token and supplies their contents to isolated sandboxed iframes with an opaque origin; it never gives the token to a frame. Mockup scripts do not run; the iframe cannot access the app or its credentials. A restrictive content security policy blocks network requests, and the sandbox blocks forms, popups and navigation out of the frame. Relative resources are unavailable unless the app separately fetches them from that same version and safely supplies them to the frame. It creates anchored comments through the same Studio API as any client. A missing file or an anchor the component cannot resolve is shown as unavailable, without losing its comment.

The viewer's selection and pin controls run outside the frame as part of the app. The app does not inject untrusted markup into its own DOM, and the frame runs no scripts. The app positions pins relative to the viewport of the exact file and version the person reviewed.

## A step, start to finish

```mermaid
flowchart LR
  start(["Step starts"]) -->|start skill| writing["<b>Writing</b>"]
  start -->|no start skill| open["<b>Open</b>"]
  writing -->|version recorded| open
  open -->|rule met, a revision requested| writing
  open -->|rule met, all approved| finished["<b>Finished</b>"]
  writing -->|attempts exhausted| failed["<b>Failed</b>"]
  failed -->|asked again| writing
```

**Starting**\
A step starts when the previous one of its flow run finished, by itself, with no extra action. With a start skill, a round writes the first version. Without one, Studio records the first version from the step's fields as the flow declares them.

**Open**\
People fill their inputs, comment and react to the current version. All people receive the same fields; each sees only their own open inputs.

**The rule decides**\
Studio counts the last reaction of each person to the current version at every reaction, deterministically, from what it recorded and the roles each reaction holds, one reaction at a time per step. On a step with a skill, if the version has any input, whether declared or added by AI, Studio refuses approval and offers sending answers for review as a revision request. Once the rule is met, the step produces a new version. If it has no inputs, people may approve or request changes. A step without skills instead offers approval even with inputs and refuses revision. Once the rule is met, approval by all counted people finishes the step. Every step ends with a person's approval.

**From one version to the next**\
A round writes the next version in the same step from the submitted reactions and their snapshots. AI consolidates the answers into read-only fields when it has what it needs, or leaves or adds inputs when it needs more. A version governs the human interaction; one round writes one version. Studio imposes no limit on revision rounds. Comments remain possible and never start a round on their own. Earlier inputs and reactions stay in history.

**Finished**\
A finished step's content is its approved version, approved library selection and its approval snapshots, with a snapshot from a person without a counted role marked as not counting. For a step without skills, later rounds receive the counted people's submitted snapshots separately; drafts are not submitted answers. It never changes: no version, input, comment or reaction is accepted on it. [Reopening](#reopening-a-step) it starts a new flow run and leaves it as it was.

**Self-healing rounds**\
A round heals itself: it has three attempts in all, whether a session fails, such as on a timeout, or the model returns a `fields.json` that does not match the step and the catalog. People see none of it; the step stays in Writing. Two mechanisms share the three attempts:

- A session that fails is tried again by the queue, on the same work item, as [Communication](/architecture/communication#work) describes.
- A result that fails Studio's checks completes its work item, since the queue knows nothing of fields. Studio then enqueues the round again as a new work item, in the same transaction that records the failed check, with what was wrong in its input, so the next attempt is told how to fix it.

Studio counts the round's attempts across its work items and enqueues each one with the attempts the round has left as its limit, so the queue gives up on it once the round's total reaches three.

**Failed**\
Only when a round's three attempts are spent does it fail, and Studio records `round.failed`. A person who may react can then ask for the round again, which starts three new attempts.

## What a round sends and gets back

The Runner fetches nothing from Studio: the request carries everything. Studio enqueues it, as defined in [Runner](/architecture/runner#input-and-output), as the payload of a `session.run` work item, in the same transaction as the round it records.

**Session variable names**\
When Studio loads a flow for use, it validates each step's declared variable names and their presence in the current Quatilo environment's vault; a missing value refuses the flow with a clear diagnostic. A round's work item carries the step's names, never their values. The Runner resolves the current values again before starting the session, as [Runner](/architecture/runner#session-variables) describes.

**What the round receives**\
The step's skill; its model, thinking and fallback, resolved from the workspace's `models.yaml` and the step's overrides; its optional [session image](/architecture/runner#rules-it-keeps); and its context limit and timeout from the step or Studio's options. A missing or invalid models file, or an undeclared provider, fails the round without enqueuing it. As versions, by path and hash: the final version of every finished step of the artifact, except those of a superseded flow run, and every earlier version of this step, with disregarded library files excluded from their file lists. Their structures and history remain available. As its request: the round's kind, the step and the number of the version it writes, the whole catalog, the current structure of the step's fields, the structure of every finished step, the snapshots of the people who approved each finished step, for each earlier version of this step its comments, its reactions and the snapshots they recorded, each with the person, the paths of each version's files where the Runner lays them out, and the folder to write in. On a new attempt after a result that failed Studio's checks, also what was wrong with it. In a flow run a reopening started, also `reopened`: the reopened step, the reason, who reopened and the superseded run.

The request also carries the step's optional read-only code access and its service selection. The Runner resolves the repositories from its workspace; Studio does not fetch or pass their code. Studio takes a snapshot of the considered [artifact files](/architecture/artifacts#artifact-file-library) when it starts the round and sends their paths and hashes in the work item. The Runner supplies them read-only. The round uses that same snapshot on every attempt; the recorded version keeps it even if the library selection changes while the round runs. A step without a start skill records the selection when its first version starts.

**The workspace explains, the code hands over data**\
Studio writes no sentence of a round's instructions. The instructions are the workspace's round text, a file `studio.yaml` names, then the request as JSON; a workspace without a round text sends the JSON alone. The same request is the Runner's input file, as the round's evidence. Studio reads the round text each time a round starts, as it reads skills; one it cannot read fails the round at once, as an invalid workspace does. What a round must write, who reads it and in which language are the company's to say, in the round text and the skills.

**What the round returns**\
Its files, among them one `fields.json`: the complete structure of the version's fields, each with its component, props, `readOnly`, `required` and, for a read-only field, its value, including any field it adds. The Runner knows nothing of fields; for it, `fields.json` is one more file.

```json
{
  "fields": [
    {
      "name": "problem",
      "component": "textarea",
      "props": { "label": "Problem" },
      "readOnly": true,
      "required": true,
      "value": "Customers drop out at the payment step."
    },
    {
      "name": "failing-methods",
      "component": "textarea",
      "props": { "label": "Which payment methods fail most often?" },
      "readOnly": false,
      "required": true
    }
  ]
}
```

## Recording a version

**From the attempt's ending**\
Studio reads the Runner's `run.attempt-ended` facts with its fact reader, as [Communication](/architecture/communication#work) describes. Only the current attempt can complete a work item, so a completed item's result comes from the current attempt.

**Who holds a round**\
A Runner records `run.validated` when it starts an attempt of a work item. From that fact, Studio records on the round's current work item the attempt and the Runner's name, which reading the step returns with the round's start and its attempt across its work items. An older attempt, or a work item that is not the round's current one, changes nothing.

**Checked, then recorded**\
For a completed item, Studio checks that its round is still the step's current round, that every hash of the result is in the content store, and that `fields.json` keeps every field the step declares, uses only components of the catalog with only the props each allows, keeps the component and props of every declared field, and gives every required read-only field a value of the type its component declares. It checks the library limits, then records the version and, as new library files considered, the files the round wrote under `files/` for people, with its structure in its own tables and the model and thinking that wrote it as the result names them, the fallback's reason included, the `version.recorded` fact and the position of its fact reader, in one transaction. A result whose library files would exceed a limit is refused with the reason; none of its files enter the library. The failed check uses an attempt. When attempts are exhausted, a person sees why and may disregard files to make room under the considered-file limit, or request another round. Disregarding files does not free space under the library's total size limit. Reading the same fact again records nothing.

## Reactions and approvals

**Approving the considered files**\
Each reaction identifies both the immutable version and the hashes of the library selection the person saw. Approving the version also approves exactly those contents, which may differ from the files the version received when it was generated. When a person changes the considered selection while a step is open, all earlier reactions on that step stop counting, even if the selection is later changed back; people react again. Only an actual change to the selection advances its revision; adding new considered files does, but considering an already considered file does not. Studio keeps the old reactions and selections in history. It serializes library writes, result recording and reactions on the artifact, refuses a reaction based on an older selection revision, and checks the rule against reactions for the current selection revision only. A finished step and its approved selection never change.

**Facts with a person as actor**\
Studio records each reaction as a fact, `version.approved` or `version.revision-requested`, with the person as actor, the roles they held, the selection revision and its hashes, and the artifact, the version and the flow run in the envelope. One approval type covers every step, so the database checks it whatever the step is called.

**Only Studio inserts approvals**\
A check constraint refuses a `version.approved` fact whose actor is not a person. PostgreSQL has four database users: the schema's owner, used only to create and migrate the schema; Studio's, the only one row-level security lets insert `version.approved`; one for the other components; and the dashboard's, which may only read. The owner of a table and a superuser are not bound by row-level security, so no component connects as either.

**What reaches an execution**\
The Orchestrator executes only a version of a step that finished by its rule, and refuses any other when it dispatches the work. It checks the approved selection along with the version and receives the considered files approved with that version, never the library's current selection in their place. A finished step never changes, so a plan's approval always rests on the approved spec it read.

A step that requires a [rollout definition](/product/concepts#studio) stores `spec.md` and `rollout.json` in the same version. Studio accepts a draft with editable questions while details are missing. A version ready for approval needs both files, and Studio revalidates their verified bytes on every approval. The current and historical version screens read the files by version and path through the authenticated API.

**Launch visibility**\
Studio's API shows the separate launch run on its artifact: its current stage, recorded metric readings, the A/B comparison and requests awaiting a person. Current launch requests appear alongside stopped execution requests in Needs me for the relevant roles. The API records `launch.decision-requested` with the person and their current roles, without calling the Orchestrator. A decision for an old request, including one made before a hold or protection, is refused. An admitted or ongoing launch keeps its artifact active.

The comparison shows control and treatment values, sample counts, their signed difference, the window and the approved decision criteria. Unavailable evidence is labeled with its reason. Studio offers promotion only for an eligible comparison and requires an admitting execution's restart role and a decision note. It shows the progress of the flag change and experiment end, including when a disable is waiting for a prior promotion to settle.

## Reopening a step

**Who and which**\
A person holding one of the roles the flow names under `reopen` reopens a finished step of the artifact's newest flow run, the one with the highest ordinal, whether it is finished or still going, with a nonblank reason of at most 10,000 characters. Studio reads those roles from the workspace's flow file as it is now, as it reads restart roles, and nobody may reopen the steps of a flow that names none. Studio refuses, in this order: an archived artifact, a run that is not the newest, a step that is not finished, a frozen artifact, an execution holding the artifact, and a person without one of the roles. Reading an artifact and reading a step give, for each finished step of the newest run, whether the caller may reopen it now and why not, from the same decision.

**Frozen, or held by an execution**\
Studio reads both from the artifact's facts. A merged pull request freezes the artifact, whether its merge step merged it or a person merged it on the code host, which the Orchestrator records when it sees it, as [Orchestrator](/architecture/orchestrator#merge) describes; a pull request closed without a merge does not. An execution run holds it from its start until it finishes, is cancelled or is resolved, so a run stopped for a person holds it too. So does a fact the Orchestrator has not read yet that may start or restart one: a flow run's end, a request to run again or a resolution request. Studio checks with the artifact's row locked. The Orchestrator holds that row while it starts an execution, so none starts in between from the end of the run being reopened.

**Nothing is edited**\
In one transaction, the reopened run becomes superseded, and a new flow run starts with the next ordinal and the reopened run's copy of the flow. It records the run it came from, the reopened step and the reason, and the person who reopened as who started it. The artifact's current flow run becomes the new run. It copies every version of the reopened run, with each version's inputs, comments and reactions. The steps before the reopened one are finished there on their approved versions, and the reopened step and the later ones wait on their last version. So the next version continues each step's numbering. The superseded run accepts no write, and a round result that arrives for it marks its work item as no longer current and records nothing.

**Running again**\
The reopened step starts at once, and each later step starts when the one before it finishes, as in any run. A step with a revision skill and an earlier version starts with a revision round from that version. Any other step starts as the flow declares. Each round receives its step's history, with the comments and reactions of each earlier version, the finished steps before it in the new run, and `reopened`. Each step finishes by the same rule as before, from the run's copy of the flow, so the same number of people and the same roles approve it again.

**In the history**\
Studio records `step.reopened` with the person, their roles, the reopened step and version, the reason and the new run. It records `version.approval-lost` for the reopened step and for every later step that was finished, each naming its version and the people whose approvals counted. Then come the new run's `flow-run.started` and its first round or version. New approvals are `version.approved` facts of the new run. The Orchestrator closes the artifact's open pull requests and deletes its branch when it reads `step.reopened`, as [Orchestrator](/architecture/orchestrator#merge) describes under "After a reopening".

## Execution runs on an artifact

**Shown on the artifact**\
Studio shows each execution run on its artifact, with its steps, how each ended, and what failed or what a step needed, read from the Orchestrator's facts. Everyone who sees the artifact sees them.

**Resolving a stopped execution**\
A partial merge, an unknown merge outcome or a [hold at the rollout gate](/architecture/orchestrator#production) leaves a pending request with its reason on the artifact. A person holding an execution's restart role records a nonblank note using **Resolved**. For a partial or unknown merge, the person first resolves the situation at the code host. Studio records the request; the Orchestrator acknowledges it or records why it rejected the request. The execution holds the artifact while the stop is current; acknowledgement releases it, and rejection permits another request if the execution is still stopped. The history retains the stop, note and acknowledgement.

**Running again, with a note**\
A person holding one of the roles an execution names under `restart` may ask to run it again, from scratch by default or continuing from its branch, and may write a note with the missing context or decision. Studio checks the person's roles and records the request as a fact, with who asked, when, which way and the note; the Orchestrator reacts to it, as [Orchestrator](/architecture/orchestrator#running-again) describes.

Reading one artifact gives each of its execution runs, read from its activity, with whether the caller may run it again now and why not; the web app shows "Rodar de novo" on every run that is not running and enables it only then. The first delivery runs again from scratch: a run that finished or was cancelled, whatever its outcome, may run again while no run of the artifact is going or stopped for a person, and the roles are those the execution names in the workspace now. Continuing is part of the design; Studio refuses it until it is delivered, and the web app shows it as not available yet (specs/036-rerun-execution).

## Studio API

**Vault administration**\
Studio authenticates each vault request and checks explicit permissions for the current Quatilo environment. An account granted vault administration may create, replace or remove a value and list names and metadata; a separate grant permits revealing a value. Reveal also requires explicit confirmation and fresh authentication through the configured authentication provider. Administrative attempts are audited without their values; if the audit record cannot be written, the operation is refused. The `quatilo` CLI uses this API, reads values from a hidden prompt or protected standard input, never from an argument, and uses authenticated TLS remotely or an equivalently protected local connection. How an operator grants these permissions is an open question.

Every client uses the same versioned API: a company's app, any system the company integrates, and the Studio web app. Quatilo ships the Studio web app, a React app built on Quatilo's UI components, as the reference client of this API: optional, used to test Quatilo, and a starting point a company may copy and change. Companies may also build their own front end on the API. The API is REST with JSON and file uploads and downloads, and a token from signing in authorizes each call. Its public contract documents requests, responses, errors and compatibility, so companies can build clients independently. Its operations are described by an OpenAPI document, and [Build your own app](/architecture/build-your-own-app) explains how a client signs in, reaches the API from its own origin, follows the streams and shows HTML safely.

**Finding work**\
Studio returns bounded pages of artifact summaries. Each summary carries the artifact's tags, its flow run going now or else its latest one, and the flow runs that finished on it, in the order they finished, so a client tells where the artifact has been without reading it. A client continues with an opaque cursor and can filter by archive state, flow of the current or latest flow run, current step, a flow that finished on the artifact, tag, work needing the signed-in person's action, stopped executions, and changes since a time. Work needing a person includes a stopped execution when that person holds its restart role. A stable order with an artifact ID as a tie-breaker makes pagination deterministic for unchanged items. A list can change between requests; a client may see an item more than once or miss one that moves into or out of its filters, and reads again when it needs a current view. The contract defines each filter, ordering, cursor and limit.

**Following a list**\
A client follows list changes through one authenticated collection stream, rather than one connection per artifact. A signal carries no artifact content and tells the client to refresh the affected bounded list. Studio coalesces changes; the client reads again after reconnecting or when a signal arrives during its read, so a disconnected or concurrent change does not leave the list stale. The stream ends when its token expires or is revoked. Artifact detail and activity have their own streams.

**The web app's navigation**\
How the web app arranges the work, its stages, the flows and steps each shows, the order of an artifact's journey and its primary action, is a navigation file supplied by the workspace, with a bundled default. Studio knows nothing of stages: the app builds them from the flows and flow runs the API answers. A workspace may associate path labels with flow steps or activity types; a state without evidence remains unknown. When the file names a flow or step the workspace lacks, Home and artifact navigation use the flows and runs Studio returns instead.

| Operation | Request | What it does |
| --------- | ------- | ------------ |
| Sign in | `POST /sessions` | Gives the person a token, through the authentication provider |
| Sign out | `DELETE /sessions` | Ends the current token |
| Read the catalog | `GET /catalog` | The components available now |
| Read the flows | `GET /flows` | The flows a person may start, with their steps and the flows each requires |
| Start a flow run | `POST /flow-runs` | Starts a flow on a new artifact, or on an existing one with no flow run going, where the flows it requires finished and it has not run |
| List artifacts | Versioned list operation | Bounded, filtered pages of artifact summaries, each with its tags, current or latest flow run and finished flow runs; active work by default, with archived work available by filter |
| Read an artifact | `GET /artifacts/{id}` | One artifact, its tags, its flow runs and steps, with each run's state, where a reopened run came from and the run that superseded one, whether the caller may reopen each finished step of the newest run, startable flows and execution runs with whether the caller may run each again |
| Work with artifact files | Versioned library operations | List and download library files, attach a file, and consider or disregard a file; read the library's history and the selections a version received and its reactions approved |
| Archive an artifact | `POST /artifacts/{id}/archive`, `POST /artifacts/{id}/unarchive` | Archives an artifact with no admitted or running work, or brings an archived one back; the artifact list can select archived work |
| Rename an artifact | `PUT /artifacts/{id}/title` | Records a person's nonblank title and keeps it over later AI values |
| Run an execution again | `POST /artifacts/{id}/execution-runs/{run}/restart` | Records a person's request to run a finished or cancelled execution run again from scratch, with an optional note, when they hold one of the roles its execution names under `restart` and no run holds the artifact; continuing is refused as not available yet |
| Resolve a stopped execution | `POST /artifacts/{id}/execution-runs/{run}/resolve` | Records an authorized person's note; the Orchestrator acknowledges or rejects the request |
| Read a step | `GET /flow-runs/{id}/steps/{step}` | The fields the step declares and its skills, the current version, the caller's own open inputs, the step's history with the model that wrote each version, every comment and reaction, the rule's progress, a writing round's start, attempt and Runner, the run's state, whether the caller may reopen the step, and the actions the caller may take now |
| Read a version | `GET …/versions/{n}`, `GET …/versions/{n}/files/{path}` | A version's structure and its files |
| Save an input | `PUT …/steps/{step}/inputs/{field}` | Saves the caller's value of an input |
| Comment | `POST …/steps/{step}/comments` | A comment on a field, optionally with an [anchor](#anchored-comments) |
| React | `POST …/steps/{step}/reactions` | `approve` or `request-revision`, recording the caller's snapshot |
| Ask again | `POST …/steps/{step}/retry` | Starts a failed round again, with three new attempts |
| Reopen a step | `POST …/steps/{step}/reopen` | Reopens a finished step of the newest flow run with a reason, starting a new flow run from it |
| Follow changes | `GET /artifacts/{id}/updates` | Server-sent events that only say something in the artifact changed |
| Follow a list | Versioned collection stream | Signals that the artifact collection changed, so a client refreshes its bounded list |
| Read and follow activity | `GET /artifacts/{id}/events`, `GET /artifacts/{id}/events/stream?after={position}` | The artifact's selected activity, first as history and then as resumable server-sent events |

**Every write names its version**\
Saving an input, commenting and reacting each name the version the person was looking at, and Studio refuses a write on a version that is no longer current, while a round is writing, or on a superseded flow run. Starting a flow run holds the artifact's row while it checks the flow's requirements and starts it, so two never start at once and the check sees the flow runs the start sees. A refused start names why: the artifact archived, a flow run going, the flow already ran there, or the required flows that have not finished. Anyone who may react may ask again for a failed round.

**The server decides**\
Reading a step returns the actions the caller may take now, and Studio checks each action again when it arrives. Reading a step returns only the caller's own open inputs; the history and a finished step's content are the same for everyone.

**Files in the web app**\
The artifact and step views show the library, each file's state and history, and controls for a person to attach, download, consider or disregard files. The step view shows the generation and current approval selections, and explains when a change makes reactions stop counting. The upload warns who receives the file. The server checks file limits and permissions on every request; the app explains refusals.

**A refresh signal, nothing more**\
An artifact's updates stream carries no data: it tells a client that the artifact changed, and the client reads it again. The collection stream follows lists as described above.

Signing out revokes the current token. Both the updates and activity streams close when their token expires or is revoked.

**Artifact activity**\
Studio projects a fixed allowlist of facts into a reduced history for each artifact. A separate fact reader builds the history in fact order, including facts from before it started. The history answers events and the last position, or zero when empty; the stream answers events strictly after a position. A client keeps the last position it applied and ignores repeats on reconnect. This is a Studio API representation, not the internal fact envelope.

The Studio families are flow runs (`flow-run.started`, `flow-run.finished`), versions and reactions (`version.recorded`, `version.approved`, `version.revision-requested`, `version.approval-lost`), and steps (`round.failed`, `step.finished`, `step.reopened`). For example, a version approval names the flow run, step, version and person. A `step.reopened` event names the person, the reopened run, step and version, and the new run, without the reason, which reading the artifact shows on the new run. A `version.approval-lost` event names the run, step and version, the reopened step, and the people whose approvals counted.

An `artifact.title-changed` event names the person and title, and `artifact.archived` and `artifact.unarchived` events name the person. An `artifact.tags-changed` event names the flow run, the flow, the step when a step's end made the change, the tags added and removed, and the tags after it; it names no person. A `run.pull-request-ready` event retains its work-item `runId`; when earlier activity identifies exactly one execution for that item on the artifact, it also names `executionRun`. An absent or ambiguous link yields no execution identifier.

The execution families are runs (`execution-run.started`, `execution-run.cancelled`, `execution-run.stopped`, `execution-run.finished`), steps (`execution-step.started`, `execution-step.ended`, `execution-step.sent-back`) and pull requests (`pull-request.branch-updated`, `pull-request.merged`, `pull-request.closed`, `pull-request.closed-outside`). For example, a step end names the execution run, step, attempt and outcome; a pull-request merge names the service, repository, number, URL and commit, and `outside`, with `by` and `at`, when a person merged it on the code host; a close outside Quatilo names the same pull request fields with `by` and `at`.

Each activity event names its position, type, time and artifact. It excludes internal envelopes, session file names, version contents, input snapshots, comment text and free-text failure reasons. Failure categories and needs can be shown; clients read version content through the existing version API.

**Hashes stay inside**\
The API names a version by its step and number, a version file by its path and a library file by an opaque identifier; content hashes never leave Studio.

## Facts Studio writes

| Fact | When |
| ---- | ---- |
| `flow-run.started` | A flow run started on an artifact |
| `artifact.title-changed` | A person changed an artifact title |
| `artifact.tags-changed` | A flow run's start or a step's end changed the artifact's tags, as the run's copy of its flow declares |
| `artifact.archived` | A person archived an artifact |
| `artifact.unarchived` | A person unarchived an artifact |
| `artifact-file.considered` | A person attached or considered a library file |
| `artifact-file.disregarded` | A person disregarded a library file |
| `artifact-file.added` | Studio added a new file a round wrote under `files/` to the library as considered |
| `version.recorded` | Studio recorded a version |
| `version.approved` | A person approved a version; its actor is always a person |
| `version.revision-requested` | A person requested a revision |
| `round.failed` | A round failed and the step waits for a person |
| `step.finished` | A step's rule was met with every counted reaction an approval; it names the files of the finished version and the approved library selection by path and hash, which the Orchestrator hands to sessions |
| `step.reopened` | A person reopened a finished step with a reason; it names the new flow run, and the reopened run is superseded |
| `version.approval-lost` | A reopening took a finished step's approval away; it names the version and the people whose approvals counted |
| `flow-run.finished` | The last step of a flow run finished; it names the artifact's title then, which the Orchestrator titles pull requests with |
| `execution-run.restart-requested` | A person asked to run an execution run again, with the roles they held, the way and their note; the Orchestrator starts the new run, and the artifact's activity shows the request without the note |

Workspace listeners name these facts, and the Orchestrator starts what they declare.

File facts identify the file, actor and the current step and version when there is one; otherwise the version is absent. They record the round as origin for generated files and a person for selection changes. Studio writes the library state and facts in the same transaction.

## The flow a run uses

**Checked when read**\
Studio reads the `flows/` folder and the catalog from its copy of the workspace and validates each flow with strict schemas, as [Decisions](/architecture/decisions) says: an invalid flow is refused whole. Requirements are checked across the folder: a flow that requires an id no valid flow has, a flow on a requirement cycle, itself included, and a flow that requires a refused flow are refused, so every flow Studio offers can be met.

**Copied when a flow run starts**\
When a flow run starts, Studio stores a copy of the flow in that run and uses it to the end, whatever the file holds later. The copy preserves variable names, not values; each session resolves values when it starts.

**What is read live**\
Skills, roles and the catalog are read as they are when they are used: the Runner mounts the workspace as it is when a round runs, roles are asked for when a person reacts, and the catalog is the one of the moment a round runs.

## Extension

**Plugins**\
Companies extend Studio, and later the Orchestrator, with plugins they write and both components load. The first things a plugin provides in Studio are who a person is and which roles a person holds.

**Two ports, kept apart**\
Authentication proves who a person is, such as through Google or Microsoft; Roles says which roles that person holds. Studio's code reaches each only through its port, so a company replaces either one with a plugin without touching the other or the rest of Studio, and authentication stays separate from authorization. Studio itself applies the roles to each step's rule.

**The first adapters**\
Authentication through local accounts: a free username, not an e-mail address, and a password, stored only as a hash. An operator creates each account with `quatilo user add`, using the person's username in `teams/`, and replaces a forgotten or leaked password with `quatilo user password`, which also ends every token the account holds, so each of its clients signs in again. Both read the password from a prompt that hides it, or from standard input, never from an argument. The first account is created only while there is none: Studio's `user-add --first` decides that no account exists and creates it in one transaction, and changes nothing when one exists, which `quatilo up` and `quatilo install` use for the [first account](/architecture/distribution#the-first-account). Roles read from the workspace's `teams/` folder.

## Ports

Each port is a record of functions, with a real adapter and an in-memory fake that pass one contract suite, as [Code structure](/architecture/code#ports-and-adapters) describes.

| Port | What it does | Adapter |
| ---- | ------------ | ------- |
| StudioStore | Keeps flow copies, artifacts and their file library, flow runs, steps, rounds, versions and their structure, inputs, snapshots and comments, and tells what the artifact's facts say of its executions | PostgreSQL |
| WorkRequests | Enqueues `session.run` inside Studio's transaction | The work queue in `packages/work-queue` |
| Facts | Reads the facts Studio follows and writes its own | The fact log in `packages/fact-log` |
| ArtifactEvents | Keeps and reads the reduced artifact activity history | PostgreSQL |
| ContentStore | Reads and stores content by hash and tells which hashes it holds | PostgreSQL, with large files in S3-compatible storage |
| Workspace | Reads `flows/`, the catalog, `models.yaml`, the providers `opencode.json` declares and the roles each execution names under `restart` | The local folder |
| Authentication | Proves who a person is | Local accounts |
| Roles | Says which roles a person holds | The workspace's `teams/` folder |
| Clock | Gives the time | The system clock |
| Ids | Gives new identifiers | Random UUIDs |

**What the domain decides**\
The pure domain validates flows and round results against the catalog, decides which actions a person may take, builds a round's request, counts the reactions against the rule and decides the step's next state. The use cases perform each decision through the ports.

## Rules it keeps

**No calls to other components**\
Studio never calls the Runner or the Orchestrator. It asks for rounds through the work queue and learns how they ended from facts.

**Files and the workspace**\
The Runner uploads every file a round writes. Studio stores content people attach to a library, and records the library and its selection. No component writes the workspace.

**Agents never react**\
Every reaction has a person as its actor, so no agent session or component approves or requests a revision.

**Only flows tag**\
An artifact's tags change only as the flows of its flow runs declare, deterministically, never by a person's request or a round's result.

**One thing at a time**\
An artifact has one flow run going at a time and each flow once, apart from the runs reopening starts, a flow run runs one step at a time, and a step runs one round at a time.

## Known limits

**No polls or votes**\
A step has no vote with a deterministic tally, such as choosing one option among several.

## Open questions

**The plugin interface**\
How a plugin is written, where it lives and how Studio and the Orchestrator load it.

**The API's bodies**\
The request and response bodies of the API.

**Execution runs in the API**\
The operations that show execution runs, ask to run one again with a note, and cancel one, and the name of the fact that records each request; see [Orchestrator](/architecture/orchestrator#open-questions).
