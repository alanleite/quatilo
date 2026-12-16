---
pageClass: entries-page runner-page
---

# Runner

How the Runner works: what it receives, what it returns, the ports behind it and the rules it keeps. It takes its work from PostgreSQL and keeps content and run events there. This page describes the Runner's contract for both kinds of session: artifact sessions, where AI writes a step's files for Studio, and code sessions, where AI edits the company's repositories on an artifact's branch. How a code session's run goes, and how code passes from one step to the next, is in [Runs](/architecture/runs).

## What it does

The Runner takes one step request, runs one OpenCode session for it in a fresh container, and returns one result. The request carries everything the session needs: the instructions, the skill, the model with its thinking and the fallback, the limits, the exact files of each input version and any person's input. The session may act as an orchestrator: when its skill says so, it starts subagents, in parallel and on other models, waits for them and continues, as [Subagents](#subagents) describes. The Runner knows nothing about flows, executions or review cycles: each round of a step's cycle is a separate run, and the requester decides what the result means.

**Instructions, a skill and files**\
The Runner receives instructions, a skill and files, and returns files. It knows nothing of a flow's fields; see [Artifacts](/architecture/artifacts#what-an-artifact-holds).

**Work, content and events in PostgreSQL**\
The Runner takes step requests from the PostgreSQL work queue, reads input files from the content store and writes new files and evidence to it, and records its run events as facts, as [Communication](/architecture/communication) describes. The content store is PostgreSQL, with large files in S3-compatible storage. The local files of the `run-step` command are the adapters for development and tests, behind the same [ports](#ports).

**Stopping for an upgrade**\
The local upgrade command asks the Runner to stop taking work and exit when its
active attempts finish, or to cancel them when forced; the Runner records the reason.
The handoff is described in [Distribution and upgrade](/architecture/distribution#upgrading-a-machine).

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 28, "padding": 12}}}%%
flowchart TB
  queue["<b>Work queue</b><br/><small>Step requests: instructions,<br/>skill, models, limits,<br/>version files, person's input</small>"]
  runner["<b>Runner</b><br/><small>Validates, prepares the<br/>run folder, watches the<br/>session, decides the outcome</small>"]
  ws["<b>Workspace</b><br/><small>Skills and OpenCode<br/>configuration</small>"]
  store["<b>Content</b><br/><small>Files and evidence,<br/>stored once by hash;<br/>large files in<br/>S3-compatible storage</small>"]
  facts["<b>Facts</b><br/><small>Run events</small>"]
  container["<b>Session container</b><br/><small>OpenCode: the main session<br/>and its subagents,<br/>removed at the end</small>"]

  subgraph pg["PostgreSQL"]
    direction LR
    queue
    store
    facts
  end

  runner <-->|claims, keeps alive,<br/>completes with the result| queue
  runner <-->|input files in,<br/>new files and evidence out| store
  runner -->|records| facts
  runner -->|starts, watches, removes| container
  ws -.->|read-only| container
```

The dotted arrow only reads. In development and tests, `step.json`, `result.json`, a local content folder and standard output take PostgreSQL's place.

## A run step by step

```mermaid
sequenceDiagram
  participant W as WorkSource
  participant R as Runner
  participant S as ContentStore
  participant F as Run folder
  participant D as Docker
  participant O as OpenCode
  W->>R: step request, claimed with a lease
  Note over W,R: the Runner renews the lease until it completes the work
  Note over R: validates the request, takes a place under the limit
  R->>S: reads each input file by hash
  R->>F: writes versions and input
  R->>D: starts the hardened container
  R->>O: creates the session, sends the instructions once
  Note over O: the main session may start subagents in child sessions
  O-->>R: every session of the run idle, or the timeout passes
  R->>O: reads the messages and token usage of every session
  R->>S: stores the messages by hash
  R->>D: removes the container, proves it is gone
  R->>F: reads the new files
  R->>S: stores the new files by hash
  Note over R: decides the outcome
  R->>W: result, accepted only from the current attempt
  R->>F: deletes the folder
```

**Validate**\
The Runner checks its configuration and the request before touching anything: every field present and typed, every version name and file path safe and unique, every hash well formed, the timeout at or below the ceiling in its configuration, the request's skill present in the workspace, and the workspace's `.opencode/` holding a `.gitignore`, without which OpenCode tries to write one into the read-only workspace and fails. A request with [preview ports](#session-previews) also needs a Runner configured to publish them. An invalid configuration starts nothing. A request the Runner refuses starts nothing either: from the work queue it fails its attempt with `request-invalid`, the problems are in a run event, and the work item is given up after that one attempt; `run-step` writes no result and exits with code 2.

**Take a place**\
It waits for a free place under the limit on runs at the same time, as [Several runs at once](#rules-it-keeps) describes. The run's timeout and its duration start when it has one.

**Prepare**\
It creates a run folder named after the run id and the attempt, reads each input file from the content store by hash, checks the hash and writes the file under the version's folder, recreating subfolders from the path. It writes the person's input to `input/input.json`. Content that is missing or does not match its hash fails the run before any container starts. For a code session or a round that requests code, it prepares the repositories from the workspace's services before starting the container, as [Code sessions](#code-sessions) and [Reading code in a round](#reading-code-in-a-round) describe. A repository that cannot be prepared fails the run before any container starts.

The Runner resolves and audits the step's declared variables before the container starts, as [Session variables](#session-variables) describes.

**Start**\
It starts one container from the request's session image, or the Runner's configured default when absent, hardened and limited as [Rules it keeps](#rules-it-keeps) lists, with the run folder, a copy of the workspace and the AI provider credentials mounted at fixed paths, a new random password for OpenCode's server, and the request's context limit on its model and its fallback as OpenCode configuration. The copy excludes `.env` and `.env.*` at every depth without regard to case, their resolved targets and hard-linked aliases, and symbolic links, without changing the workspace. A skill or configuration that is a symbolic link is absent in the copy. If inspection or resolution of a named environment link fails, no container starts. It waits until OpenCode has loaded the workspace's configuration: it asks every 100 ms, and accepts once OpenCode's agents read the same twice 200 ms apart. The container never pulls an image: one missing from the machine fails the run.

**Send**\
Before using a model that requires an external integration, the Runner connects that integration and waits for the requested model to appear. The wait is bounded by the run's timeout; if the model does not appear or the integration cannot be connected, the run fails with a diagnostic. The same rule applies before switching to a fallback model.

It creates the main OpenCode session over HTTP with the request's model and thinking, and sends the instructions once, with the request's skill, naming the session and the message with ids it chooses. If sending fails in a way that leaves arrival unknown, it reads the session's messages: instructions that arrived are not sent again, and when arrival can be neither proven nor ruled out the run is lost.

**Wait**\
It waits until the run is finished, the timeout passes, or a cancel arrives. The run is finished only when the main session is idle and no child session is still running or still has a report waiting for the main session, as [Subagents](#subagents) describes. When the AI provider fails the main session's model, it moves the session to the fallback and keeps waiting, as [When the provider fails](#when-the-provider-fails) describes. On a timeout or a cancel it stops every session of the run over HTTP.

**Collect the evidence**\
It lists the run's child sessions, reads the messages and token usage of the main session and every child session from OpenCode, and stores the messages in the content store by hash, as the run's evidence. After a timeout or a cancel it reads only within the stop grace of its configuration, since OpenCode's data disappears with the container.

**Remove the container**\
It removes the container and proves it is gone. When the sessions could not be stopped or the stop grace passed, it removes the container at once, and what it could not read stays unknown.

**Collect the output**\
Only now, with nothing left that could change the files while they are read, and only when OpenCode reported the main session finished without error, it hashes every file under `output/files/` without following links and stores the content the store does not have.

**Publish**\
For a code session, and only when the run would otherwise succeed, it commits what the session changed in each repository, pushes to the artifact's branch and ensures the pull requests, as [Code sessions](#code-sessions) describes.

**Return**\
It decides the outcome from what it observed, hands the result to the WorkSource and deletes the run folder. With `--keep`, the folder stays for debugging and its path is printed.

## Input and output

The step request and the result are JSON documents with strict schemas in `packages/contracts`, which the Runner and its requesters, Studio and the Orchestrator, import alike. With the `run-step` command they are files.

**The session work item**\
In PostgreSQL, a request is a `session.run` work item, which Studio and the Orchestrator both produce. Its payload is the step request without `runId` and `attempt`: the session, the versions and the input. The Runner takes the work item's id as `runId` and the queue's attempt number as `attempt`, and records the result in the [fact](/architecture/communication#work) that ends the attempt.

### The step request

```json
{
  "runId": "run-7f3a",
  "attempt": 1,
  "session": {
    "instructions": "Write the first version of the spec. The request is in /run/input/input.json.",
    "skill": "write-spec",
    "model": "provider/model-a",
    "thinking": "high",
    "fallback": { "model": "provider-b/model-b", "thinking": "low" },
    "image": "company/session:local",
    "contextLimit": 200000,
    "timeoutSeconds": 1800,
    "preview": [3000]
  },
  "versions": [
    {
      "name": "brief",
      "version": 2,
      "files": [
        { "path": "brief.md", "hash": "sha256:9f2c…" },
        { "path": "images/flow.png", "hash": "sha256:41ab…" }
      ]
    }
  ],
  "input": { "comment": "Keep the first release small." }
}
```

Hashes are shortened here; each is `sha256:` followed by 64 hexadecimal characters.

**`runId` and `attempt`**\
The work item's id and the queue's attempt number; with `run-step`, chosen by whoever writes the file. Both are returned unchanged. The run folder and the container are named after both, so a new attempt never meets what an older one left.

**`session`**\
The instructions sent once to OpenCode, the workspace skill it uses, the main session's model as `provider/model` with its thinking, OpenCode's variant of that model, and the fallback model with its own, both from the workspace's [`models.yaml`](/product/workspace#what-each-folder-configures) unless the step changed them, its optional image, the context limit passed to OpenCode for the model and its fallback, and the timeout in seconds. The thinking and the fallback are optional: without a thinking the model runs with its own default, and without a fallback a provider's failure ends the run. The timeout covers the whole run, subagents included, from the moment the run has its place under the limit. Subagents' models come from the workspace, not from the request.

**`session.preview`**\
Optional container TCP ports to publish for [session previews](#session-previews). The Orchestrator passes the session step's declaration through to the Runner.

The request also carries the effective session variable names, never their values; see [Session variables](#session-variables).

**`versions`**\
The input versions, each with a name, its number and the exact path and content hash of every file. The Runner never looks a version up: it writes exactly these files.

**`input`**\
Any person's input as JSON, or `null`. The Runner does not read it; it only writes it as a file for the session.

**`code`**\
Present only for a code session, as [Code sessions](#code-sessions) describes: the artifact's branch, given whole, how to prepare it, and optionally `pullRequest`, the title of its pull requests in one line of at most 256 characters, the Markdown links to the approved work, and the footer in one line.

```json
{
  "code": {
    "branch": "quatilo/art-7f3a",
    "prepare": "continue",
    "pullRequest": {
      "title": "fix: Payment fails on Safari",
      "links": "- Artifact: [Payment fails on Safari](https://studio.example.com/#/artifacts/art-7f3a)",
      "footer": "Quatilo execution run 0193c2, step implement, attempt 1"
    }
  }
}
```

### The result

```json
{
  "runId": "run-7f3a",
  "attempt": 1,
  "outcome": "succeeded",
  "diagnostic": null,
  "output": {
    "files": [
      { "path": "spec.md", "hash": "sha256:c07d…", "size": 5120 },
      { "path": "spec.html", "hash": "sha256:5e90…", "size": 9340 },
      { "path": "rules.json", "hash": "sha256:b81f…", "size": 210 }
    ]
  },
  "usage": { "inputTokens": 48210, "outputTokens": 6034 },
  "evidence": { "messages": "sha256:77e1…" },
  "durationMs": 412000,
  "ran": { "model": "provider-b/model-b", "thinking": "low", "fallback": "usage-limit" }
}
```

A run that did not succeed returns no output:

```json
{
  "runId": "run-7f3a",
  "attempt": 2,
  "outcome": "failed",
  "diagnostic": "timeout",
  "output": null,
  "usage": { "inputTokens": 121400, "outputTokens": 15210 },
  "evidence": { "messages": "sha256:a3b9…" },
  "durationMs": 1804210,
  "ran": { "model": "provider/model-a", "thinking": "high", "fallback": null }
}
```

**`output`**\
Only on `succeeded`. `files` lists every file the session wrote under `output/files/`, with its path, hash and size; the content is already in the content store. Which files a step writes is its skill's business, such as the Markdown, HTML and JSON of a flow's final version in [Artifacts](/architecture/artifacts#what-an-artifact-holds); the Runner does not judge them.

**`usage`**\
The tokens OpenCode reported, summed over the main session and every child session, whatever the outcome, or `null` when any session did not report them or could not be read. An answer whose message has no token counts, and a session that failed with zero tokens, count as not reported. Never zeros in place of a missing number.

**`evidence`**\
The hash of one document in the content store that holds the messages of the main session and of every child session, each with its agent, model, tool calls and token counts. When some sessions could not be read, the document holds the others and lists those as unreadable; `evidence` is `null` only when no session could be read. Evidence is never an artifact.

**`durationMs`**\
From the moment the run has its place under the limit, when its timeout starts too, to the result.

**`code`**\
Only on a succeeded code session: the branch, and for each declared repository its service, the start commit, the end commit, whether the step pushed and its pull request. Every other result has no `code` key.

```json
{
  "code": {
    "branch": "quatilo/art-7f3a",
    "repositories": [
      {
        "service": "checkout-web",
        "startCommit": "4b825dc6…",
        "endCommit": "9e1f0a2b…",
        "pushed": true,
        "pullRequest": { "number": 12, "url": "https://github.com/example/checkout-web/pull/12" }
      }
    ]
  }
}
```

**`ran`**\
The model and thinking the main session ran on at the end, `null` for a run with no thinking, and why it moved to the fallback: `credential-refused`, `usage-limit`, `rate-limit` or `provider-unavailable`, or `null` when it ended on the request's model. `ran` itself is `null` when no main session was created, such as when the image is missing.

### The command

`serve` is the Runner: a process that takes `session.run` work items from the work queue, as [Communication](/architecture/communication#work) describes, and runs up to `runsAtOnce` of them at the same time. `run-step` runs one request from local files with the local adapters, for development and tests.

```text
runner serve --config <config.json> --workspace <folder>
runner run-step --config <config.json> --step <step.json> --workspace <folder> --store <folder> --out <result.json> [--keep]
```

`serve` reads the database from `DATABASE_URL`, never from the workspace or a request. At start it takes its name's lock, writes its name and instance on standard error and removes what an earlier `serve` of its name left behind, as [Identity](#identity) describes, before it waits for PostgreSQL. It claims a work item only when it has a free place, renews each lease while its run lasts, and waits and tries again while PostgreSQL does not answer. On SIGINT or SIGTERM it claims nothing more, cancels every run, records each one's `interrupted` result and exits.

| Exit code | `serve` | `run-step` |
| --------- | ------- | ---------- |
| 0 | Stopped by SIGINT or SIGTERM, every run concluded | The run succeeded; the result is written |
| 1 | A defect stopped the process; the reason is on standard error | The run failed, was interrupted or was lost; the result is written |
| 2 | The arguments, the configuration, the workspace or `DATABASE_URL` are invalid, or another `serve` with the same name runs on the machine; nothing was cleaned or claimed | The request, the arguments or the configuration are invalid; nothing ran and no result is written |
| 3 | | The run started but its result could not be written; the reason is on standard error |

### The configuration

```json
{
  "name": "runner-a",
  "image": "ghcr.io/anomalyco/opencode@sha256:43f16071bfdb76c734c30d9b93d56cbfd6702846f821ac28ada5d2dc386ba15a",
  "runsFolder": "/home/operator/quatilo/runs",
  "credentialsFolder": "/home/operator/.quatilo/ai-providers",
  "timeoutCeilingSeconds": 3600,
  "cpus": 2,
  "memoryMiB": 4096,
  "processLimit": 512,
  "runsAtOnce": 2,
  "stopGraceSeconds": 10,
  "unreachableGraceSeconds": 60,
  "leaseSeconds": 120,
  "renewSeconds": 30,
  "attemptLimit": 3,
  "pollSeconds": 1,
  "code": {
    "app": {
      "appId": "123",
      "installationId": "456",
      "privateKeyFile": "/home/operator/.quatilo/github-app.pem"
    },
    "cacheFolder": "/home/operator/quatilo/repositories",
    "apiUrl": "https://api.github.com"
  }
}
```

One JSON file, named by `--config` and validated strictly: a mistyped field or an unknown key makes it invalid. The image, the runs folder and the credentials folder are required; the other fields may be left out, and the values above are their defaults, except `name`, whose default is the machine's hostname, as [Identity](#identity) describes. `cpus`, `memoryMiB`, `processLimit` and `runsAtOnce` are the limits that each installation changes. The image must be pinned by digest. The stop grace bounds how long the Runner reads the evidence after a timeout or a cancel, and the unreachable grace how long OpenCode may stop answering before the run is lost. The lease, the renewal interval, the attempt limit and the polling interval are the work queue's, which only `serve` uses; twice the renewal interval must be below the lease. One runs folder belongs to one Runner configuration.

`code` enables repository access; a Runner without it refuses every code request. `app` names one GitHub App installation and its local private key file; the Runner generates and renews its own short-lived installation token. As an explicit alternative, `tokenFile` names a file holding a fine-grained token on its first line; the two modes cannot be combined. `cacheFolder` names the folder of clones the Runner keeps, and `apiUrl` the code host's API, GitHub's by default. Neither credential file nor cache may lie, once links are resolved, inside the runs folder, the credentials folder or the workspace; the App key also stays outside the Quatilo repository. The runs folder cannot lie inside the credentials folder or workspace. The machine's Git must be 2.32 or later; otherwise the configuration is invalid.

`previewHost` enables [session previews](#session-previews). It has no default and must be a private IPv4 address (RFC 1918) assigned to the Docker host's intended LAN interface, for example `"previewHost": "10.42.0.216"`. A public, loopback or wildcard address is invalid.

## Identity

**A name and an instance**\
Every Runner process has a name, which people read, such as `runner-a` or `runner-b`, and an instance, a new random identifier each time the process starts. The name comes from `name` in the configuration; without it, it is the machine's hostname up to its first dot, lowercased. A name holds only lowercase letters, digits and hyphens, from 1 to 63 characters, and starts and ends with a letter or a digit; a configured name or a hostname that breaks this is an invalid configuration, so the configuration must then name the Runner.

**One name per Runner**\
Each Runner's name is unique. A second `serve` with the same name on the same machine refuses to start: each `serve` holds the lock file `/tmp/quatilo-runner-<name>.lock` for as long as it runs, and the operating system frees it when the process ends, however it ends. A lock file that is a link, or another user's, also refuses the start. Two machines never share a name, by rule; nothing checks it across machines.

**Who took each attempt**\
The Runner claims each work item as `<name>/<instance>`, which the queue keeps with the attempt, and every fact it records names it as actor, `runner/<name>`. The fact that ends an attempt also names the name and instance of the Runner that held the attempt, which differs from its actor when another Runner records that the attempt's lease ran out. See [Communication](/architecture/communication#work).

**Labels on every container**\
Every run container carries its Runner's name (`quatilo.runner`), instance (`quatilo.runner.instance`), command (`quatilo.runner.command`, `serve` or `run-step`) and run (`quatilo.run`, `<runId>-<attempt>`). Every run folder holds `runner.json` with the same name, instance and command, at its root, which no container mounts.

**Cleanup at start**\
Before anything else, `serve` removes every container labelled with its name and the command `serve`, proving each gone, and every folder of its runs folder whose `runner.json` names its name and `serve`. Since no other `serve` of that name runs on the machine, none of them belongs to a run in progress. It reports each removal and each failure on standard error, and a failure never stops it from starting. A folder whose container could not be listed, removed or proven gone stays, since that container may still write in it. It never removes what `run-step`, another name or a container without a name started, and it never changes the queue: an attempt the earlier process held ends when its lease runs out.

**What the operator removes by hand**\
What a renamed Runner left under its old name, what a `run-step` killed before its end left, and a run folder without `runner.json`, which a Runner killed the instant after creating it leaves empty.

## Folder layout

The paths inside the container are fixed by the Runner; the request cannot change them.

```text
/run/
  versions/<name>/...       read-only   each input version
  workspace/                read-only   the run's copy of the workspace, without .env files
  input/input.json          read-only   the person's input from the request
  input/repositories.json   read-only   the prepared repositories, when requested
  output/files/...          writable    the files of the new version
  repos/<service>/...       read-only for a round; writable for a code session
  secrets/ai-providers/     read-only   the AI provider credentials folder named in the configuration
```

On the machine, the run folder holds `runner.json`, `versions/`, `input/`, `output/` and the workspace copy under the configured runs folder, named `<runId>-<attempt>`, and for a session with repositories `repos/` and `git/`, the working trees and their Git data; `git/` is never mounted. The AI credentials folder is mounted from where it is. OpenCode's own data and `/tmp` live in memory, in tmpfs, and disappear with the container; the rest of the container's filesystem is read-only.

## Outcomes

| Outcome | Diagnostic | When |
| ------- | ---------- | ---- |
| `succeeded` | `null` | OpenCode reported the main session finished without error, no session of the run was still running, the container is proven gone and the output was collected |
| `failed` | `session-error` | OpenCode reported an error in the main session that is not a provider's failure, such as a bad request, an answer it could not read, a model it has no route to, or a tool |
| `failed` | `provider-failed` | The AI provider refused or failed the main session's model, and the run had no fallback left, as [When the provider fails](#when-the-provider-fails) describes |
| `failed` | `integration-unavailable` | An external integration could not be connected or its requested model did not appear within the readiness wait |
| `failed` | `timeout` | The run passed `timeoutSeconds` and the Runner stopped it |
| `failed` | `out-of-memory` | The container passed its memory limit, and Docker killed it or a process inside it |
| `failed` | `container-failed` | The container did not start, or exited before the session ended |
| `failed` | `image-missing` | The selected image is not on the machine; it is never pulled |
| `failed` | `content-missing` | An input file's content is not in the content store |
| `failed` | `content-mismatch` | An input file's content does not match its hash |
| `failed` | `output-invalid` | The output holds something other than plain files and folders, such as a link, or a code session's working tree is no longer a real folder or holds Git metadata outside the paths its ignore rules exclude |
| `failed` | `runner-failed` | The Runner could not prepare the workspace copy, write the run folder or the content store, such as on a full disk, or met a defect during the run |
| `failed` | `request-invalid` | A request from the work queue that the Runner cannot run, such as a skill missing from its workspace; nothing started |
| `failed` | `repository-failed` | A repository could not be prepared, committed or pushed for a reason other than a moved branch, such as an unreachable remote or a missing base branch |
| `failed` | `branch-moved` | The remote refused a code session's push because the branch is no longer at the head prepared for this attempt |
| `failed` | `code-host-failed` | Finding or opening a code session's pull request failed |
| `interrupted` | `cancelled` | Ctrl-C or a cancel stopped the run |
| `lost` | `session-unreachable` | OpenCode stopped answering, and how the session ended is unknown |
| `lost` | `prompt-unconfirmed` | Sending the instructions failed, and their arrival can be neither proven nor ruled out |
| `lost` | `container-not-removed` | The container could not be proven gone |

**Succeeded is not good work**\
`succeeded` means only that OpenCode finished the main session without error. A child session's error is not the run's: OpenCode reports it to the main session, whose skill decides what to do, and it stays in the evidence. Whether the files are right is for the requester and the people reviewing them.

**Unknown is never succeeded**\
The outcome is decided by one pure function from what the Runner observed. Any observation that is missing or unknown leads to `failed` or `lost`, never to `succeeded`.

**A closed list**\
Every result carries exactly one diagnostic from this table, `null` only on `succeeded`. A new diagnostic is a change to the result's contract.

**Interrupted discards the work**\
On Ctrl-C or a cancel, the Runner stops every session of the run, keeps the evidence it reads within the stop grace, removes the container, discards what the session wrote and returns `interrupted`.

**Lost restarts from scratch**\
A lost run is never resumed: OpenCode sessions are not reopened. A new attempt starts with a new folder, container and session.

**Only succeeded completes the work item**\
Every other outcome fails the attempt. A work item whose request the Runner refuses with `request-invalid` is given up at once, after that single attempt. After any other outcome, the work item goes back to the queue for a new attempt, up to the attempt limit, as [Communication](/architecture/communication#work) describes. A paid failure, such as a session that times out, therefore runs and costs up to the attempt limit times.

**Out of memory**\
When the container passes its memory limit, Docker may kill only its largest process, such as OpenCode's server or a script a session runs, and leave the container running with its out-of-memory flag set. While it waits, the Runner reads the container's state on every poll: a container that carries that flag, running or exited, ends the run with `out-of-memory` at once. The Runner does not stop the sessions or read their messages, so the evidence and usage are `null`, and it removes the container as at any other end.

## When the provider fails

**What counts as the provider's failure**\
OpenCode classifies every error of an AI provider. These types mean the provider, not the answer, failed the main session's model call: `provider.auth`, a credential the provider refused; `provider.quota` and `provider.go-limit`, a usage limit or credits spent; `provider.rate-limit`; `provider.internal`, a server error such as 500 or 503; and `provider.transport`, a broken connection. OpenCode retries the last three by itself, with growing waits, and fails the session when it gives up, after about a minute and a half. The Runner reads the main session's last messages on every poll and counts a signal when the session failed with one of these types, or while OpenCode waits to retry one of the last three for at least 30 seconds because the provider asked it to. Every other error, a bad request, an answer OpenCode could not read, a model or thinking it has no route to, a tool's, never counts: a bad answer is the round's to try again, and a wrong model in the workspace fails at once so people fix it.

**The same session goes on with the fallback**\
On a signal, while the main session runs on the request's model and the request names a different fallback, the Runner moves it within the attempt: it stops the call waiting for a retry, when there is one, switches the session to the fallback model and thinking, records `run.model-fallback` with both models, the reason and the provider's error, and sends one fixed message asking the session to continue from where it stopped. The message carries an id the Runner chose and follows the rule of [the instructions](#rules-it-keeps): never sent twice without proof that it did not arrive, and a run whose message's arrival is unknown is lost. From then on only what the session records after that message counts, so the first model's failure is never read as the fallback's. The session keeps its conversation and the files it wrote, and the attempt still counts once.

**When no fallback is left**\
A run switches once. A signal on the fallback, a request without a fallback or with one equal to its model, and an interrupt, switch or message OpenCode refuses stop every session of the run and end it `failed` with `provider-failed`. The work item goes back to the queue like any failure, and every new attempt starts on the request's model again: each session starts with its first model.

**Child sessions keep their models**\
Subagents run on the models their agents name in the workspace, and the Runner does not switch them; a child's failure goes to the main session, whose skill decides, as before.

## Ports

Each port is a record of functions, with a real adapter and an in-memory fake that pass one contract suite, as [Code structure](/architecture/code#ports-and-adapters) describes.

| Port | What it does | Adapter |
| ---- | ------------ | ------- |
| WorkSource | Gives the next step request, keeps its lease, and takes its result | The PostgreSQL work queue: claims a work item with a lease, renews it while the run lasts, and records the result only while its attempt is current, with the fact that ends the attempt in the same transaction |
| ContentStore | Reads and writes content by hash | PostgreSQL, each content stored once by hash, with large files in S3-compatible storage |
| RunEvents | Records what happens during a run | Facts in PostgreSQL |
| RunFolders | Takes and frees a place under the limit; creates, fills, lists and deletes run folders; finds and deletes those an earlier process of its name left | The local disk, under the configured runs folder |
| Containers | Starts the hardened container, stops and removes it, proves it is gone; lists containers by label | Docker |
| NameLocks | Holds the Runner's name for the life of the process | A lock file in `/tmp` |
| AgentSession | Creates the main session with its model and thinking, sends the instructions, watches it and its child sessions, reads every session's messages and usage and the main session's last failed call, moves it to another model and sends it the message to continue, stops them | OpenCode's server over HTTP |
| Clock | Gives the time, for durations and the timeout | The system clock |
| Ids | Gives new identifiers, such as event ids | Random UUIDs |
| Repositories | Prepares a code session's repositories in the run folder, commits what the session changed and pushes to the artifact's branch on the head it prepared | The machine's `git` command, with a cached bare clone per repository |
| CodeHost | Finds the open pull request from the artifact's branch to the base branch, or opens one | GitHub's REST API; other code hosts later as plugins |
| Vault | Checks declared names and resolves their current values with an audit of each delivery | Encrypted values in PostgreSQL; master key outside the database |

WorkSource, ContentStore and RunEvents also have a local adapter, which the `run-step` command uses for development and tests:

| Port | Local adapter, for development and tests |
| ---- | ---------------------------------------- |
| WorkSource | Reads `--step`, writes `--out`; there is no lease to keep |
| ContentStore | A folder, `--store`, holding each content at `sha256/<hex>`, the 64 hexadecimal characters of its hash |
| RunEvents | JSON lines on standard output |

The other eight ports use the same adapter in development and tests; the tests of Repositories use local bare repositories as remotes, and those of CodeHost a local stand-in of GitHub's API, so no test reaches a code host.

**What the domain decides**\
The pure domain validates the request, builds the folder layout and the container's mounts from it, decides which errors are the provider's and when a waiting retry counts, decides the outcome and diagnostic from the observations, and builds the result. The use case performs each step through the ports, so every decision is tested with values and fakes, with no Docker or OpenCode.

## Session variables

**Names, not values, in work**\
The request carries the effective variable names for one step, never their values. The loaders reject invalid, duplicate or reserved names and check that each value exists in the current environment's vault. Before starting a container, the Runner resolves each current value again. A missing value, unavailable vault or value that cannot be decrypted fails the attempt before the session starts, with a diagnostic naming the problem and variable without the value.

**One session, one set of values**\
The Runner supplies only the resolved vault variables to that session's environment. The main session and its subagents share them. Rotation or removal affects a session started afterwards, not one already running; revocation at the external service is separate. An operator revokes a compromised credential at its service and stops active sessions when needed.

**Records without values**\
The Runner records each authorized or refused delivery with the environment, variable name and version, Runner, step, run and attempt, never the value. The Orchestrator records plugin deliveries with their provider and invocation. Administrative operations record who acted, the environment, name, version, time and whether the request was allowed; a delivery records access, not proof that a credential was used at an external service. If the audit cannot be written, Quatilo performs no sensitive operation or delivery. Values do not enter requests, results, facts, command-line arguments or Quatilo logs.

**Protecting outputs**\
Before persistence or publication, Quatilo masks exact known values in session messages and diagnostics and refuses output files and repository changes that contain them. Such a refusal fails the attempt as a security rule, not a judgment of quality. It also refuses plugin responses containing known values before producing facts, and masks plugin diagnostics. Exact matching can produce false positives, especially for short values. It does not detect every transformed, partial or encoded value, or prevent a session or plugin from sending a value to an allowed destination.

**The vault's boundary**\
Each Quatilo environment uses its own database-backed vault and master key, with no fallback to another environment. Workspaces sharing an environment and vault are not isolated from one another. The operator protects the master key outside PostgreSQL, the workspace and all session mounts, backs it up separately from the encrypted database and tests recovery; losing it makes its values unreadable. Master-key rotation re-encrypts values with a recoverable procedure. A database backup retains encrypted values even after their active records are removed.

Only Studio's database user writes vault values; audit records are append-only. The Runner host, Docker daemon and processes authorized to read the vault or master key are trusted. A Runner with broad access to the vault and key can read more than a step declares if compromised; per-step selection is not a cryptographic boundary against that Runner. The plugin boundary is described in [Orchestrator](/architecture/orchestrator#capability-plugins). A variable supplied at container creation may be visible through Docker inspection. Quatilo keeps values out of persistent temporary files, and verifies the injection path rather than inferring its safety from command-line arguments alone.

**What a session can disclose**\
A session can read and disclose every value supplied to it, including to its model or any address it reaches, since its network is [open](#rules-it-keeps). The company limits credentials by step, privilege and lifetime, and restricts session network access in its own infrastructure where it needs to. Masking, a container, instructions to the model and network restrictions reduce risk but cannot guarantee that a value the session receives stays secret. Provider credentials mounted separately are also readable by the session and its subagents.

## Rules it keeps

**A hardened container**\
Each run gets its own container, shared by the main session and its subagents. Each setting closes one way out:

- A read-only root filesystem, so a session cannot change the image's programs or leave files outside its run folder and tmpfs.
- Every Linux capability dropped, so root inside the container cannot mount filesystems, change the network or use other kernel privileges.
- No new privileges, so no program inside can gain privileges it did not start with, such as through setuid.
- OpenCode's data and `/tmp` in tmpfs, with OpenCode's home folder in it, so nothing of a run stays on disk after the container is removed.
- The user and group ids of the process that runs the Runner, so the files a session writes are the engineer's to delete, and the session reads credentials files the engineer alone can read, such as of mode 600.
- OpenCode's server port published only on `127.0.0.1`, so only processes on the machine reach it, never the network.
- CPU, memory and process limits from the [configuration](#the-configuration), so a runaway session cannot starve the machine or the other runs.

**Never pull**\
The workspace's `models.yaml` may name an `image` for all its sessions. The company builds it locally on each Runner machine outside Quatilo; it must provide the OpenCode server interface. Studio and the Orchestrator put that name in the session request. Without it, the Runner uses its configured image by digest. The selected image must already be on the machine; the Runner starts the container with pulling turned off. Tags can change content; use a digest when content must be pinned.

**The session image**\
The default is OpenCode's official V2 image, pinned by digest (OpenCode 2.4.5), as it is published, with no Claude Code and no Node. `bun run runner:image` pulls exactly that digest; nothing of a machine, and no credential, is in it. Credentials remain in the separate read-only mount, not in an image.

**AI providers**\
Sessions reach AI providers through OpenCode. OpenCode Go and OpenRouter use API keys; external integrations such as `claude-agent` use their own credentials. A workspace may select a local session image that provides Claude Code and passes its credential from the mounted credentials folder to the integration. The credential is never baked into the image. Which providers each release supports is in [Releases](/status/releases).

**A lease it cannot keep stops the run**\
The Runner measures each lease from the time left the queue reports, never by comparing its clock with the database's. When a renewal is refused, or none succeeds before the lease is within the renewal interval of its end, it stops the run as on a cancel, removes the container and records no result: a later claim ends that attempt.

**A password for each run**\
OpenCode's server gets a new random password in each run's container, and the Runner calls it with that password, so another process on the machine cannot drive the session.

**Absence proven**\
After removing the container, the Runner lists the machine's containers by the run's container name. Only an empty list proves it is gone; anything else makes the run lost.

**The instructions are sent once**\
The Runner never resends the instructions without proof that they did not arrive: the message's id is in neither the session's messages nor its inbox. The Runner names the session and the message with ids it chooses, and OpenCode answers a second send with the same id with the first message, so even a resend cannot add a second one.

**Nothing stays behind**\
The run folder is always deleted at the end, whatever the outcome, unless `--keep` is given. What remains of a run is its result, the content and evidence in the content store, and its events. When the Runner itself is killed in the middle of a run, the next `serve` of its name removes the container and folder it left, as [Identity](#identity) describes.

**Limits from two places**\
The timeout comes in the request, up to a ceiling in the Runner's configuration, and covers the main session and every subagent. CPU, memory and processes are set in the Runner's [configuration](#the-configuration), and only there; a request cannot raise them. They hold per container, so the main session and its subagents share them.

**Several runs at once**\
Runs share nothing: each has its own folder, container and sessions, named after its run id and attempt. The Runner's configuration sets how many runs run at the same time; the limit counts runs, not subagents. `serve` claims a work item only when it has a free place. Every `run-step` command that uses the same runs folder shares its places: a command beyond the limit waits for a free one, a cancel ends the wait with `interrupted`, and the wait does not count toward the timeout. A place held by a command that died is freed without anyone's action.

**The AI provider credentials are a folder**\
The credentials are one local folder on each Runner's machine, named in the configuration and mounted read-only into the container, with one file per provider. Files such as `opencode-go` and `openrouter` hold API keys; `claude-agent` holds a Claude Code setup token. A run does not start when that folder contains, at any depth, a `.env` or `.env.*` entry, a hard link to a workspace environment file, or any symbolic link; names are matched without regard to case. An inspection failure also stops the run. The workspace's OpenCode configuration names the files it needs, such as `{file:/run/secrets/ai-providers/openrouter}`; a session image may instead read a mounted credential and supply it to its integration. The folder holds the credentials of every provider the session's models use: the request's model, its fallback and every model the workspace's agents name. The credentials are never in the request, the workspace, the result or PostgreSQL, and the workspace's `.env` does not hold them: that file is the Orchestrator's, for the scripts it runs. These provider credentials are separate from the session variable vault and are not restricted by its per-step list.

**Open network, on purpose**\
The session container uses Docker's default bridge network, with no proxy, firewall or allowlist of its own: the main session and every subagent reach the internet and the local network, and so reach the remote MCP servers the workspace's OpenCode configuration names. The isolation comes from the rest of the container: a read-only root filesystem and workspace, the AI provider credentials only as files in `/run/secrets/ai-providers`, and no Studio or Git credential in the session. A company that wants to restrict where sessions connect does so in its own infrastructure, such as a firewall on the Runner's machine or network.

## Session previews

A session step can declare `preview: [3000]` under `session` in its execution file. The list has one to sixteen distinct TCP ports, from 1 to 65535 except OpenCode's control port, 4096. Only a step that declares ports gets preview bindings.

Docker assigns an ephemeral host port to each declared port on `previewHost` alone. The Runner checks every mapping before starting the image's entrypoint and supplies one environment variable per container port, for example `QUATILO_PREVIEW_URL_3000=http://10.42.0.216:49152`. The Runner's assigned value takes precedence over any inherited value for that name. A preview image must provide `/bin/sh` and the standard `sleep` and `mv` commands for this startup handoff. The session starts the app on `0.0.0.0` inside the container and passes that URL to its browser. OpenCode's control port stays on host loopback. If a mapping or its handoff fails, the Runner fails startup and follows the same container cleanup as for any other run.

The published port is reachable by anyone who can route to the configured address while the app is up; the URL grants no authentication and uses plain HTTP. Use a trusted LAN, restrict access with Docker-aware host firewall rules where needed, and serve only disposable data without secrets. Do not forward the port to the internet. Container removal also removes the bindings. After a Runner crash, the same [orphan cleanup](#identity) applies; a preview can remain live until the orphan is removed. If the Runner crashes before handing off the URLs, the entrypoint stays gated and the app never starts.

## Reading code in a round

A round can request read-only access to all workspace services or to named services. The Runner resolves the selection from its workspace, fetches each selected repository's current base branch into its cache and prepares its files under `/run/repos/<service>`. Each repository is mounted read-only, without Git metadata, and `/run/input/repositories.json` lists the services and their paths.

Git credentials remain outside the container. A round never creates or pushes a branch, commits changes or opens a pull request. A missing or invalid selected service, or a Runner without code configuration, refuses the request; a repository that cannot be prepared fails the run.

## Code sessions

A request with `code` is a code session: AI edits the company's repositories on the artifact's branch instead of writing a version's files. [Runs](/architecture/runs) describes how code passes from one step to the next; this section is the Runner's part.

**The repositories come from the workspace**\
The request names only the branch and how to prepare it. The Runner reads every service of its workspace's `services/` when it checks the request, and prepares each one's repository. A request whose branch is the base branch of any service, a workspace with no service or with an invalid one, and a Runner without `code` in its configuration refuse the request with `request-invalid`.

**Prepared before the container**\
For each service, the Runner reads the remote heads of the base branch and of the artifact's branch, fetches them into its cached clone of the repository, and checks out a working tree in the run folder: from the branch's head where it exists, from the base's head where it does not. It records the branch's head it saw, or that the branch did not exist: that is the head this attempt may push on.

| `prepare` | Working tree | Use |
| --------- | ------------ | --- |
| `continue` | The branch's head, or the base's where it does not exist | A first run and a native retry |
| `update` | As `continue`, with the base's head merged in and not committed; conflicts stay marked in the files and are listed for the session | A retry after a merge met a conflict |
| `from-scratch` | The base's head, whatever the branch holds | Running again from scratch |

**Files only in the container**\
Each working tree is mounted on its own at `/run/repos/<service>`, so the session can change what is inside it but cannot replace it, and `/run/input/repositories.json` lists each repository's service, path, base branch, whether the branch existed and its conflicted files. The working trees hold no Git metadata: each one's Git data sits beside it in the run folder's `git/`, which no container mounts, and the clones and the token stay outside every run folder.

**Published after the session**\
Only when the run would otherwise succeed, with nothing failed so far, and no cancel or lost lease came, the Runner commits each repository the session changed, ignoring what its ignore rules exclude, in one commit per repository with a message it composes from the request. It refuses the whole step with `output-invalid`, pushing nothing, when a working tree is no longer a real folder or holds an entry named `.git` outside its ignored paths. Then it pushes each repository whose branch head changed, only to the artifact's branch and only on the head it prepared, checked by the remote at the push, so a moved branch fails the attempt with `branch-moved`; it checks the cancel before each push, and a cancel met during a push lets that push finish and still ends the run cancelled. Last, it ensures the pull request of every branch that holds commits its base does not, whether this attempt or an earlier one pushed them. Each push, pull request and failure is a run event.

**The pull request's title and description**\
When the request names `pullRequest`, the Runner titles each pull request it opens with its title and builds the description from four sections, in order: the session's summary, the request's links, the session's checks, and the request's footer. The session writes them to `pull-request.json` in its output folder: a nonblank `summary` of at most 20,000 characters, and optionally `checks`, at most 50 nonblank lines of at most 500 characters each. A missing or invalid file never fails the step. The description then says that the session wrote no summary and reported no checks. When the Runner finds an open pull request and the session wrote a valid file, it sets the title and description again, so a later session, such as the validation, replaces the summary and the checks. A session that wrote none leaves an existing pull request as it is. The Runner cuts the summary so the description stays within GitHub's 65,536 characters. A failed update leaves the earlier text and does not fail the step, since the code is already pushed. A request without `pullRequest` gets a title and a line naming the branch and the run.

**What goes on and what stays**\
A step that changed nothing in a repository pushes nothing there. For a service without required signing, starting from scratch replaces the branch, so a step that changed nothing sets it to the base's head. Pushes across repositories are not atomic: when one is refused after another pushed, the earlier push stays, and the next attempt prepares from it.

**GitHub App signatures**\
When a service requires signing, it uses an HTTPS GitHub repository and the Runner's App installation. The Runner creates a detached commit through GitHub's Git Database API and checks that GitHub verifies its signature and that its tree and ordered parents match the local commit. It fetches that exact object by SHA. Every such candidate must pass before any artifact branch is updated. The final Git push still requires the exact prepared branch head, and signed publication refuses a non-fast-forward replacement. If the push response is uncertain, the Runner reads the remote head and confirms publication only if it finds the exact verified commit there. Read-only sessions and services without required signing use their usual paths.

**Git apart from the machine**\
The Runner's Git commands ignore the machine's user and system Git configuration, run no hook and never prompt. App mode accepts GitHub HTTPS repositories and local paths, never an SSH identity; token-file mode also supports SSH. The Runner gets a usable credential for each remote Git command and code host call, renewing an App token before expiry. A Git credential passes only in that process's environment: never on a command line, in a URL, in a file of the run folder, in a request, a result, an event or the evidence.

**The outcome file is one more file**\
A code session's skill writes its outcome among its output files, which the Orchestrator reads, as [Orchestrator](/architecture/orchestrator#how-a-step-ends) describes. The Runner collects it like any other output file and never reads it.

## Subagents

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 28, "padding": 12}}}%%
flowchart TB
  runner["<b>Runner</b><br/><small>Waits for every session,<br/>reads every session's<br/>messages and usage</small>"]
  ws["<b>Workspace</b><br/><small>Agents, their models<br/>and permissions</small>"]
  subgraph oc["OpenCode, in the run's container"]
    direction TB
    main["<b>Main session</b><br/><small>The request's model,<br/>instructions and skill</small>"]
    a["<b>Child session</b><br/><small>Subagent A, on the<br/>model its agent names</small>"]
    b["<b>Child session</b><br/><small>Subagent B, on<br/>another model</small>"]
    main -->|starts; report when idle| a
    main -->|starts; report when idle| b
  end
  runner -->|watches every session| oc
  ws -.->|read-only| oc
```

The main session starts both subagents at once; each reports back when it goes idle. The dotted arrow only reads.

**The session may orchestrate**\
When its skill says so, the main session starts subagents through OpenCode's `subagent` tool, several at once and on other models, waits for their reports and continues. Each subagent runs in its own child session, inside the same OpenCode server in the same container. The Runner does not start, choose or limit subagents; it only watches them.

**Agents and models come from the workspace**\
Which agents exist, their models and which of them the main session may start are the workspace's OpenCode configuration, in `.opencode/agents/` or its `opencode.json`. The request's model is the main session's model; a subagent whose agent names no model uses it too. How deep subagents may nest is also the workspace's configuration.

**The run waits for every session**\
A subagent runs in the background: the main session may go idle while a child still works, and wakes up when the child's report arrives. So the Runner reads the run every 250 ms and treats it as finished only when, in every reading over at least 500 ms with none in between that disagrees, no session of the run is active, no subagent job of the run is running, no session of the run has an item in its inbox, no permission request or question of the run is pending, and the main session has not failed. It finds the child sessions by their parent and reads all of this from OpenCode's server. In the proof of concept, the main session went idle while its children still worked in every orchestrated run.

**Timeout and cancel cover the children**\
On a timeout or a cancel, the Runner stops every session of the run and removes the container, which ends any child session still running.

**Evidence and usage cover every session**\
The evidence holds the messages of the main session and of every child session. Usage is the sum over all of them, and `null` when any one did not report its tokens or could not be read.

**What subagents share**\
Subagents share the run's container, folder, CPU, memory, timeout and credentials. The limit on runs at the same time counts runs, not subagents.
