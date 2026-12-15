---
pageClass: entries-page
---

# Runs

How the Runner runs one step of an execution, and how code passes from one step to the next with no shared disk. What an execution is, as a company writes it, is in [Workspace](/product/workspace#executions), and how the Orchestrator runs it in [Orchestrator](/architecture/orchestrator).

This page describes runs whose sessions change code. The request, result, folder layout and outcomes of every session, and the details of a code session, are in [Runner](/architecture/runner#code-sessions).

## The life of a run

```mermaid
sequenceDiagram
  participant O as Orchestrator
  participant DB as PostgreSQL
  participant R as Runner
  participant G as Git and the code host
  participant C as Session container
  O->>DB: work: run step on the artifact's branch
  R->>DB: claims the work
  Note over R: creates a temporary folder named after the run
  R->>DB: downloads the input versions
  R->>G: prepares every declared repository on the artifact's branch, with its Git credential
  Note over R: mounts a workspace copy and the versions read-only
  R->>C: starts the container, with no Git or Runner Git credential
  C-->>R: session ends
  R->>G: commits and pushes each changed repository, opens its pull request
  R->>DB: completes the work with each repository's commit, fact: run finished
  Note over R: deletes the folder
  O->>DB: reads how the step ended
```

**Prepare**\
For each run, the Runner creates a temporary folder named after the run's id. It downloads the versions the run needs, read-only, prepares every repository the workspace's services declare on the artifact's branch, which the request names, starting from the service's base branch where the branch does not exist yet, mounts a read-only workspace copy and starts the container. When the request asks, it first brings the base branch into the artifact's branch, leaving any conflict marked in the files for the session, or starts again from the base branch, discarding what the branch holds.

**Execute**\
The session edits files in the repositories: the container uses no Git and does not receive the Runner's Git credential. Its declared session variables are described in [Runner](/architecture/runner#session-variables).

**Return**\
After the session, outside the container, the Runner sees what changed in each repository, makes one commit per step in each repository that changed, pushes only to the artifact's branch and only where something changed, and opens that repository's pull request when it has none. A push is accepted only if the branch's remote head is still the one the Runner prepared for that attempt; otherwise the attempt fails. A pull request is opened for every branch that holds commits its base does not, also when an earlier attempt pushed them, so a retry opens one an earlier attempt could not. It completes the work with each repository's commit before and after the step.

**The Git credential stays with the Runner**\
The Runner keeps the Git credential outside the session's container: it prepares the repositories before the session starts and commits and pushes after it ends, so the agent never sees the token. Its configuration names the local GitHub App credentials or an explicit fine-grained-token alternative, as [Runner](/architecture/runner#input-and-output) describes.

**Clean up**\
Only after returning everything does the Runner report the run finished, and then it deletes the folder. Nothing on its disk is needed by the next step.

## Code between steps

```mermaid
flowchart TB
  main["main of each repository"]
  impl["Session step: implement"]
  tests["Script step: tests"]
  review["Session step: review"]
  branch[("The artifact's branch,<br/>in every repository")]
  main -->|starts the branch| branch
  branch <-->|prepared before,<br/>pushed after| impl
  branch -->|prepared before| tests
  branch <-->|prepared before,<br/>pushed after| review
```

**One branch per artifact**\
Every step of every execution run on an artifact works on the artifact's branch, named with a prefix and the artifact's id, the same in every repository.

**No change, nothing pushed**\
A repository a step did not change gets no commit and no push.

**Every Runner reads and writes Git**\
Any Runner can take any step, because each one prepares what it needs and pushes what it produced.

**Code and output files take separate paths**\
Repository changes pass through Git; uncommitted repository files, such as installed dependencies or build output, are lost when the folder is deleted. Session output files pass separately, as [Orchestrator](/architecture/orchestrator#an-execution-step-by-step) describes. There is no shared disk to keep consistent across machines.

## Faster runs

**Cache and folder reuse**\
Each machine keeps a clone of every repository it prepares and fetches only what is new into it before each run, and keeps a cache of the content it downloaded, by hash, and may reuse prepared folders between runs, so a run downloads and fetches only what changed.
