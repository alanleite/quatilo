# Contract change: the Studio API

Changes to [spec 007's API contract](../../007-studio/contracts/api.md), which is updated in place.

## Errors

A new 403 code, `role-required`: the person holds none of the roles the execution names under `restart` in the workspace now, or the execution is missing there.

A new 409 code, `execution-run-going`: the execution run is going, or a run of the artifact is going or stopped for a person and holds it.

A new 409 code, `restart-mode-unavailable`: the request asks to continue, which is not delivered yet.

## `GET /artifacts/{id}`

Also answers `executionRuns`, the artifact's execution runs read from its activity, in the order they started, each with whether the caller may run it again now:

```json
"executionRuns": [
  { "id": "0193…", "execution": { "id": "implement", "name": "Implement", "version": 1 },
    "state": "cancelled", "kind": "needs", "startedAt": "…", "endedAt": "…",
    "restart": { "canRestart": true } },
  { "id": "0194…", "execution": { "id": "implement", "name": "Implement", "version": 1 },
    "state": "going", "kind": null, "startedAt": "…", "endedAt": null,
    "restart": { "canRestart": false,
      "reason": { "code": "execution-run-going", "message": "the execution run is still running" } } }
]
```

`state` is `going`, `finished`, `cancelled` or `stopped`; `kind` is how a cancelled or stopped run ended. `reason.code` is the code the request would answer, or `workspace-invalid` when the teams cannot be read. Empty when the artifact has no execution run.

## `POST /artifacts/{id}/execution-runs/{run}/restart`

Body `{ "mode"?: "from-scratch" | "continue", "note"?: string | null }`, every field optional: `mode` defaults to `from-scratch`, and a missing, null or blank `note` is none; a note holds at most 10,000 characters.

Answers 202 `{ "executionRun": "<run>", "mode": "from-scratch" }` once Studio recorded `execution-run.restart-requested`; the Orchestrator starts the new run when it reads the fact, and the artifact's activity shows it.

Refused with `not-found` when the artifact or the run on it does not exist, then `restart-mode-unavailable`, then `execution-run-going`, then `role-required`; `invalid-request` for another body; `workspace-invalid` when the teams cannot be read.

## The fact

`execution-run.restart-requested` v1, produced by Studio, its actor the person, naming the artifact:

```json
{ "executionRun": "<uuid>", "execution": "implement", "mode": "from-scratch",
  "note": "Use the v2 endpoint.", "roles": ["engineering"] }
```

The artifact's activity projects it with `person`, `executionRun`, `execution` and `mode`, never the note or the roles. The Orchestrator's `execution-run.started` names `cause: { "kind": "restart", "executionRun": "<earlier run>", "by": "<person>" }` and is caused by the request.
