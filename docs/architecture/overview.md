---
pageClass: entries-page overview-page
---

# Architecture overview

The rules Quatilo's code follows, what each part owns, where data lives and the path of a change. Each item states a rule and the mechanism that enforces it, and links to the page with the detail. What each release includes is in [Releases](/status/releases), and what is built in [Build status](/status/build).

## Map

### Components and PostgreSQL

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 20, "padding": 12}}}%%
flowchart TB
  clients["<b>API clients</b><br/><small>Company apps and the<br/>Studio web app</small>"]
  ws["<b>Workspace</b><br/><small>Read-only folder: flows,<br/>listeners, executions,<br/>services, scripts, skills</small>"]
  subgraph comps["Components"]
    direction LR
    studio["<b>Studio</b><br/><small>Runs flows; the only<br/>writer of approvals<br/>and versions</small>"]
    orch["<b>Orchestrator</b><br/><small>Evaluates listeners,<br/>executes approved<br/>plans, merges</small>"]
    runner["<b>Runner</b><br/><small>Runs each step in a<br/>fresh folder; holds<br/>the Git credential</small>"]
  end
  subgraph pg["PostgreSQL"]
    direction LR
    approvals["<b>Approvals</b><br/><small>Facts whose actor<br/>is a person</small>"]
    versions["<b>Artifact versions</b><br/><small>Immutable lists<br/>of paths and<br/>hashes</small>"]
    facts["<b>Facts</b><br/><small>Append-only log<br/>of what happened,<br/>read in order</small>"]
    work["<b>Work items</b><br/><small>Requests to act;<br/>one Runner holds<br/>each with a lease</small>"]
    content["<b>Artifact content</b><br/><small>Files and evidence<br/>stored once by hash;<br/>large files in<br/>S3-compatible storage</small>"]
  end

  clients -->|calls| studio
  ws -.->|read| comps
  comps -->|append, read| facts
  studio -->|records| approvals
  studio -->|records| versions
  studio -->|creates| work
  orch -->|creates| work
  runner -->|claims| work
  runner -->|uploads| content

  classDef external stroke-dasharray: 5 5
  class clients external
```

### Runs and the outside world

```mermaid
flowchart TB
  orch["<b>Orchestrator</b>"]
  runner["<b>Runner</b>"]
  scripts["<b>Workspace scripts</b><br/><small>Run in the Orchestrator,<br/>with only their declared<br/>variables</small>"]
  session["<b>OpenCode session</b><br/><small>One container per step,<br/>without Runner Git credentials</small>"]
  outside["<b>Outside world</b><br/><small>Deploy, feature flags,<br/>metrics</small>"]
  git["<b>Git and the code host</b><br/><small>The company's repositories;<br/>one branch per artifact</small>"]

  orch -->|runs| scripts
  runner -->|runs| session
  scripts -->|reach| outside
  orch -->|merges pull requests| git
  runner -->|prepares, pushes,<br/>opens pull requests| git

  classDef external stroke-dasharray: 5 5
  class outside external
```

Dashed boxes are outside Quatilo; the dotted arrow only reads.

## Invariants

**No calls between components**\
Studio, the Orchestrator and the Runner exchange only events stored in PostgreSQL: facts and work items. HTTP is used only at the edges: API clients call Studio, and the Runner calls OpenCode inside a session. See [Communication](/architecture/communication).

**Facts are append-only and ordered**\
Every statement that inserts into `quatilo.facts` takes one advisory lock, so facts become visible in the order of their numbers; triggers refuse update, delete and truncate. Each reader stores its last fact number in the same transaction as what it did with it. See [Communication](/architecture/communication#facts).

**One attempt counts**\
A Runner claims a work item with a lease it renews, and PostgreSQL lets only one Runner hold it. Each attempt has a number, and a result from an attempt that is no longer current is refused. See [Communication](/architecture/communication#work).

**Approvals come only from people, through Studio**\
Only Studio's database user can insert approval facts, and a check constraint refuses an approval whose actor is not a person. Studio authenticates the person and checks their role in the flow before writing it. See [Decisions](/architecture/decisions).

**Only Studio records artifact versions**\
The Runner uploads content by hash; Studio records the version in one transaction, after checking that the attempt is current. See [Artifacts](/architecture/artifacts).

**Versions never change**\
A version is a fixed list of file paths and content hashes. An approval records the version it approves, and a plan version records the spec version it was based on; a step that ended never gets another version, so that spec stays the one people approved. See [Artifacts](/architecture/artifacts#how-it-is-stored).

**The Orchestrator never receives code, and merges**\
Code travels only by Git, on the artifact's branch of each repository. The Orchestrator considers only what that branch holds on the code host, and merges the artifact's pull requests when every one is ready. A merge with an unknown outcome is not repeated blindly: the Orchestrator checks the code host, and holds and calls a person when it cannot check. See [Orchestrator](/architecture/orchestrator#merge).

**The outside world through a port or a workspace script**\
The code host is behind its own port, with GitHub as its first adapter. The Orchestrator has no deploy, feature flag or metrics client; it runs a workspace script, behind a port, with a defined input and output. See [Decisions](/architecture/decisions).

**No shared disk**\
Each run starts in a new folder named after the run, which the Runner deletes when the run ends. Code passes between steps only through Git, on the artifact's branch. See [Runs](/architecture/runs).

**The session never uses Git or holds the Git credential**\
The Runner prepares every declared repository before the session, and commits and pushes after it, outside the session's container. See [Runs](/architecture/runs).

**A lost Runner's work restarts from scratch**\
A Runner that cannot reach PostgreSQL for about two minutes stops its sessions. After about three minutes without a sign of life, the Orchestrator records `runner.lost` and returns the work to the queue for a new attempt. See [Communication](/architecture/communication#runners).

**The workspace is read-only configuration**\
No component writes to it, and the Runner supplies a read-only copy to sessions without its `.env` files. Session and plugin variable values live in the vault, as [Decisions](/architecture/decisions) describes. The workspace is trusted session input; operators keep secrets out of session-readable files and aliases. See [Workspace](/product/workspace).

**Event contracts are checked on both sides**\
The envelope is stored in fixed columns and the payload as jsonb, validated by the Zod schema of its type and version in `packages/contracts` before insert and after read. A reader stops on a type or version it does not know, and `contracts:check` fails when the exported JSON Schemas drift. See [Communication](/architecture/communication#envelope).

**Hexagonal modules, no classes**\
Each module keeps its decisions in a pure domain that receives time, identifiers and randomness as data; infrastructure sits behind ports, each with a real adapter and a fake that pass one contract suite. `lint` and `architecture:check` enforce the rules. See [Code structure](/architecture/code).

## Components

| Component | Owns | Writes | Reads | Never |
| --------- | ---- | ------ | ----- | ----- |
| Studio | Flows as they run, artifacts and their versions, reactions and approvals, the APIs | Approval facts, artifact versions, work items for its AI sessions | Workspace, facts, artifact versions | Executes a plan; uploads content; calls another component |
| Orchestrator | Evaluating the workspace's listeners, the execution of an approved plan, merging, and later deploy, feature flags and rollback | Work items for session steps, its facts, such as `runner.lost`, merges through the code host | Workspace, facts, approved versions, the artifact's pull requests | Receives code; talks to a tool other than the code host without a script; records a Quatilo approval or a version |
| Runner | Each run's folder, the session container, the Git credential, its AI provider credentials | Artifact content and session evidence by hash, run events as facts, commits on the artifact's branch and its pull requests, the completion of its work items | Work items, the artifact files each lists by hash, the workspace, Git | Records a version; accepts a result; approves; writes the workspace; passes the Git credential to the session |

## Data

| Data | Where | Written by | Read by |
| ---- | ----- | ---------- | ------- |
| Facts | PostgreSQL, `quatilo.facts` | The component that owns each type; approval facts only by Studio | Every component, from the position it stored |
| Work items | PostgreSQL, with every attempt and the Runner that claimed it | Studio and the Orchestrator create them; the Runner holding the lease completes them | Runners |
| Artifact versions and approvals | PostgreSQL | Studio | Studio and the Orchestrator |
| Artifact content and session evidence | Stored once by hash in PostgreSQL; large binary files in S3-compatible storage | The Runner, before Studio records the version | The Runner preparing a run |
| Workspace | A folder; each component reads its own copy | People, outside Quatilo | Studio, the Orchestrator, the Runner |
| Code | The company's Git repositories, each declared by a service; one branch per artifact | The Runner pushes; the Orchestrator merges | The Runner |
| Session and plugin variable values | The environment's PostgreSQL, encrypted with a master key outside the database | Studio, for authorized people | The Runner and Orchestrator, for declared names; Studio, for authorized retrieval |
| Script secrets | The workspace's `.env` file, which its `.gitignore` always names | People, outside Quatilo | The Orchestrator, for only the variables each script declares |
| Code host credentials | An App key file local to each component, or an explicitly configured fine-grained token | People, outside Quatilo | The Runner and the Orchestrator, never a session |
| AI provider credentials | A local folder on each Runner's machine | People, outside Quatilo | The Runner, which mounts it read-only into each session |

PostgreSQL holds encrypted session and plugin variable values, not their master key or the company's code. Git never holds artifacts, and no disk is shared between machines. See [Decisions](/architecture/decisions).

## The path of a change

```mermaid
sequenceDiagram
  participant API as API client
  participant S as Studio
  participant DB as PostgreSQL
  participant O as Orchestrator
  participant R as Runner
  participant G as Git and the code host
  API->>S: inputs, comments and reactions
  S->>DB: work: a round of the flow step
  R->>DB: claims the work, uploads content by hash
  S->>DB: checks the attempt, records the version
  API->>S: approves the plan version
  S->>DB: fact: version approved, actor is a person
  DB-->>O: new facts
  Note over O: a workspace listener matches the fact and starts the execution
  loop each step
    O->>DB: work: run step on the artifact's branch
    R->>G: prepares every declared repository on the branch
    Note over R: session runs in its container
    R->>G: commits, pushes and opens pull requests
    R->>DB: completes the work with each repository's commit
    O->>DB: reads how the step ended, decides the next step
  end
  O->>G: merges the pull requests when all are ready
```

Studio's AI sessions run through the Runner the same way as the Orchestrator's. [Studio](/architecture/studio) shows how a step goes round by round, and [Runs](/architecture/runs) shows one run step by step.

## Open questions

**The exact YAML formats**\
Apart from flows and the catalog, which [Studio](/architecture/studio) sets, the workspace examples are illustrations; the format of those files is open.

**The Studio API's bodies**\
The request and response bodies of the [Studio API](/architecture/studio#studio-api) are open.
