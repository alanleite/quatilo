# Contract: the code part of the step request and the result

The schemas live in `packages/contracts` (`src/domain/runner/step-request.ts`, `step-result.ts`, `types/session-run.ts`, `types/run-events.ts`). Everything here is optional or added, so artifact sessions, and Studio, which produces them, do not change (spec FR-004, CI-004). Until the first release a contract may change in place (decisions.md, Event contracts); `session.run` and the facts stay version 1.

## Request

```json
{
  "runId": "run-7f3a",
  "attempt": 1,
  "session": { "instructions": "…", "skill": "implement-plan", "model": "provider/model-a", "contextLimit": 200000, "timeoutSeconds": 1800 },
  "versions": [],
  "input": null,
  "code": {
    "branch": "quatilo/art-7f3a",
    "prepare": "continue"
  }
}
```

**`code`**: optional. Absent: an artifact session, exactly as before. Present: a code session on every repository the workspace's `services/` declares.

**`code.branch`**: the artifact's branch, given whole by the requester; the Runner never composes it. One to 200 characters matching `^(?!HEAD$)(?!.*\.lock(?:/|$))[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*(?:/[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*)*$`: segments split by `/`, each runs of letters and digits joined by exactly one `.`, `_` or `-` (so `a.-b` and `a--b` are refused), no segment ending in `.lock`, and not `HEAD`. The Runner also refuses a branch equal to the base branch of any service.

**`code.pullRequest`**: optional (added by [spec 110](../../110-reopen-step/spec.md)): `{ title, links, footer }`, the pull request's title in one line of at most 256 characters, Markdown links to the approved work, and the footer in one line. The Runner builds the description from the session's `pull-request.json` summary, `links`, the session's checks and `footer`, and sets the title and description again on an open pull request when the session wrote a valid `pull-request.json`. Without it, the Runner's earlier title and one-line description apply.

**`code.prepare`**: how the Runner prepares each repository before the session.

| Value | Prepares | Use |
| ----- | -------- | --- |
| `continue` | The branch's remote head where it exists, the base branch's head where it does not | Every first run and native retry |
| `update` | As `continue`, then merges the base branch's head into it without committing, conflicts left marked | A retry after a merge met a conflict |
| `from-scratch` | The base branch's head, whatever the branch holds; the branch is replaced at the push | A rerun from scratch |

The `session.run` payload carries the same `code` object, without refinements beyond the branch's pattern, as for the rest of the payload.

## Inside the container

```text
/run/repos/<service id>/        writable    the working tree, with no Git metadata, one mount per repository
/run/input/repositories.json    read-only   the prepared repositories
```

```json
{
  "branch": "quatilo/art-7f3a",
  "prepare": "update",
  "repositories": [
    { "service": "checkout-web", "path": "/run/repos/checkout-web", "base": "main", "branchExisted": true, "conflicts": ["src/cart.ts"] }
  ]
}
```

## Result

A succeeded code run adds `code`; every other result has no `code` key.

```json
{
  "runId": "run-7f3a",
  "attempt": 1,
  "outcome": "succeeded",
  "diagnostic": null,
  "output": { "files": [{ "path": "outcome.json", "hash": "sha256:…", "size": 61 }] },
  "code": {
    "branch": "quatilo/art-7f3a",
    "repositories": [
      {
        "service": "checkout-web",
        "startCommit": "4b825dc6…",
        "endCommit": "9e1f0a2b…",
        "pushed": true,
        "pullRequest": { "number": 12, "url": "https://github.com/example/checkout-web/pull/12" }
      },
      { "service": "payments-api", "startCommit": "c3d9…", "endCommit": "c3d9…", "pushed": false, "pullRequest": null }
    ]
  },
  "usage": { "inputTokens": 48210, "outputTokens": 6034 },
  "evidence": { "messages": "sha256:…" },
  "durationMs": 412000
}
```

Commits are 40 or 64 lowercase hexadecimal characters. `startCommit` is the branch's remote head at preparation, or the base's head where the branch did not exist, in every preparation mode, so a start from scratch still shows the head it replaced. `endCommit` is the branch's head after the step: the pushed commit, or `startCommit` when nothing was pushed (also when the branch still does not exist). `pullRequest` is the open pull request the Runner found or opened, present when the branch exists after the step and holds commits its base does not, whether or not this step pushed; otherwise `null`. The schema refuses `code` on any outcome other than `succeeded`.

## New diagnostics

All three have the outcome `failed` and go back to the queue like every failure except `request-invalid`. For a service that [requires signed commits](../../099-github-signed-commits/contracts/signing.md), a refused or unconfirmed signature is `repository-failed`.

| Diagnostic | When |
| ---------- | ---- |
| `repository-failed` | A repository could not be prepared, committed or pushed for a reason other than a moved branch, such as an unreachable remote or a missing base branch |
| `branch-moved` | The remote refused a push because the branch's head is no longer the one prepared for this attempt |
| `code-host-failed` | Finding or opening a repository's pull request failed |

`output-invalid` also covers a working tree whose root is no longer a real directory, or that holds an entry named `.git`, in any letter case, outside the paths its ignore rules exclude.

## New facts and events

Each also prints as a run event line on standard output, like every other run event.

| Type | Payload besides `runId` and `attempt` |
| ---- | ------------------------------------- |
| `run.repositories-prepared` | `repositories`: how many were prepared; `conflicted`: how many have a conflicted file |
| `run.repository-pushed` | `service`, `branch`, `commit` |
| `run.repository-failed` | `service`, `phase` (`prepare`, `commit`, `push` or `pull-request`), `reason`: why a repository failed, so the operator sees it with the diagnostic |
| `run.pull-request-ready` | `service`, `number`, `url`, `opened`: true when the Runner opened it, false when it found it |

## The outcome file

`outcome.json` at the root of the output files is the Orchestrator's (its fields are `outcome`, `reason` and `need`). The Runner collects it as any output file and never reads it.
