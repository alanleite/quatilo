# Contract: the Studio API

REST with JSON on `http://127.0.0.1:<port>`. Every operation except signing in needs `Authorization: Bearer <token>`. A person is named by their username. Versions are named by step and number, files by path; no response holds a content hash.

## Errors

Every refusal answers `{ "error": { "code": "<code>", "message": "<text>", "problems": ["…"] } }`, `problems` only where there are several.

| Status | Codes |
| ------ | ----- |
| 400 | `invalid-request`: a body or a path that does not match |
| 401 | `unauthenticated`: no token, an unknown or expired one, or a wrong username or password at sign-in |
| 403 | `role-required`: the person holds none of the roles an execution names under `restart` ([spec 036](../../036-rerun-execution/contracts/api.md)) |
| 404 | `not-found`: an artifact, flow, flow run, step, version, field or file that does not exist |
| 409 | `stale-version`, `round-writing`, `round-failed`, `step-finished`, `step-waiting`, `not-an-input`, `required-input`, `inputs-require-review`, `no-revision-skill`, `round-not-failed`, `flow-run-going`, `flow-already-ran`, `requirements-unmet` (its `problems` are the missing flow ids), `invalid-value`, `execution-run-going`, `restart-mode-unavailable`, `artifact-archived`, `artifact-not-archived`, `artifact-busy` |
| 422 | `workspace-invalid`: the catalog or the flow cannot be read or is invalid, with its problems |

## Operations

The versioned artifact list and collection stream are specified in [spec 053's API contract](../../053-studio-list-queries/contracts/api.md). The unversioned operations below remain available.

### `POST /sessions`

Body `{ "username": string, "password": string }`. Answers 201 `{ "token": string, "username": string, "expiresAt": ISO time }`.

### `DELETE /sessions`

Ends the bearer token and answers 204. An invalid token answers 401.

### `GET /catalog`

200 `{ "components": { "<name>": { "description", "value", "props": { "<prop>": PropType } } } }`, as in [workspace.md](./workspace.md).

### `GET /flows`

200 `{ "flows": [Flow], "refused": [{ "file": string, "problems": [string] }] }`. `Flow` is `{ id, name, version, requires: [string], title?: { step, field }, steps: [{ id, name, skills: { start?, revision? }, fields: [Field], rule: { minPeople, roles } }] }`, where `Field` is `{ name, component, props, readOnly, required }`.

### `POST /flow-runs`

Body `{ "flow": string, "artifact"?: string }`. Without `artifact`, a new artifact. Answers 201 `{ "artifact": string, "flowRun": string }`. Refused with `artifact-archived` when the artifact is archived ([spec 037](../../037-artifact-archive/contracts/api.md)), then `flow-run-going` when the artifact has a flow run going, then `flow-already-ran` when it has a flow run of this flow, then `requirements-unmet` when the flow has requirements and no `artifact` is named, or a required flow has no finished flow run on it ([spec 009](../../009-flow-requires/contracts/api-change.md)).

### `GET /artifacts` and `GET /artifacts/{id}`

200 `{ "artifacts": [Artifact] }` and 200 `Artifact`: `{ id, title, createdBy, createdAt, archived, archivedAt, archivedBy, flows: [{ id, name, finished }], flowRuns: [{ id, ordinal, flow: { id, name, version }, state, startedBy, startedAt, finishedAt, steps: [{ id, name, state, version }] }] }`, where `title` is a string or null, `archivedAt` and `archivedBy` are null unless `archived`, and `version` is the current version's number or null. `flows` lists each flow that ran on the artifact, in the order it first ran, with its latest run's name and whether any of its runs finished. `GET /artifacts/{id}` also answers `startable: [{ id, name, canStart, reason?: { code, message, missing? } }]`, every flow of `GET /flows` with whether it can start on the artifact now, `reason.code` being the code the start would answer and `missing` the required flows not finished; empty when the flows cannot be read. It also answers `executionRuns`, the artifact's execution runs with whether the caller may run each again now ([spec 036](../../036-rerun-execution/contracts/api.md)).

`GET /artifacts` and `?archived=false` list artifacts that are not archived; `?archived=true` lists only archived ones. Any other value or a repeated parameter answers `invalid-request` ([spec 037](../../037-artifact-archive/contracts/api.md)). `GET /artifacts/{id}` answers an archived artifact too.

### Artifact file library

The authenticated library routes, upload format, limits, operation identities and download protections are in [spec 056's library contract](../../056-artifact-library/contracts/library.md). Library responses expose file IDs and metadata, never hashes.

### `POST /artifacts/{id}/archive` and `POST /artifacts/{id}/unarchive`

No body, or `{}`. Answers 204. Archiving is refused with 409 `artifact-archived` when the artifact is archived, then 409 `artifact-busy` when work or processing remains; unarchiving with 409 `artifact-not-archived` when it is not archived. Other mutations of an archived artifact are refused with `artifact-archived` ([spec 041](../../041-archive-artifacts/contracts/api.md)).

### `PUT /artifacts/{id}/title`

Body `{ "title": string }`, not whitespace-only. Returns 204, including for a repeated title after a person has edited it. The first person edit records a fact even if it equals the generated title.

### `POST /artifacts/{id}/execution-runs/{run}/restart`

Body `{ "mode"?: "from-scratch" | "continue", "note"?: string | null }`. Answers 202 `{ "executionRun", "mode" }` once the request is recorded; the Orchestrator starts the new run ([spec 036](../../036-rerun-execution/contracts/api.md)).

### `POST /artifacts/{id}/execution-runs/{run}/resolve`

Body `{ "note": string }`, nonblank after trimming and at most 10,000 characters. A person holding a current restart role for the stopped run's execution may record it. Answers 202 `{ "executionRun": string }` when the request is recorded, not when the run is released. The Orchestrator later records `execution-run.resolved` or `execution-run.resolution-rejected`; a rejected request may be made again. A duplicate or non-stopped run returns 409, a missing role 403, and a malformed note 400. The artifact's `executionRuns` includes `state`, stop `reason`, `canResolve` for the caller, and `resolutionPending: true` while a projected request awaits a reply.

Both rollout holds (`resource-check` and `external-merge`) accept this action. The person-authored fact references the current rollout wait in `causedBy`. If the hold clears or changes before acknowledgement, the Orchestrator rejects the stale request. Resolution closes the execution and cannot admit launch.

### `POST /artifacts/{id}/launches/{launch}/decisions`

The artifact detail's `launches` lists the current phase and schedule, protection readings, `comparison` (or `null`), outcomes and pending request with its allowed actions and `canDecide`. Body `{ "request": "<request UUID>", "action": "recheck" | "disable" | "service-reversal" | "promote", "note"?: string }`. A person holding a restart role of the admitting execution may answer only the current request. Promotion requires eligible comparison evidence and a nonblank note. Answers 202 `{ "launch": string }` when the decision is recorded. Studio returns 400 for a malformed body or missing promotion note, 403 for a missing role, 404 for a missing launch or artifact, and 409 for an archived artifact or a request that is no longer answerable. The Orchestrator answers the fact independently. See the [launch controller contract](../../071-durable-launch/contracts/controller.md) and the [comparison contract](../../072-launch-comparison/contracts/comparison.md).

### `GET /flow-runs/{id}/steps/{step}`

200:

```json
{
  "artifact": "…",
  "flowRun": "…",
  "selectionRevision": 0,
  "consideredFiles": [],
  "step": { "id": "shape", "name": "Shape the idea", "state": "open", "fields": ["problem", "audience", "value"], "skills": { "start": "shape-idea", "revision": "reshape-idea" } },
  "current": {
    "number": 1,
    "fields": [
      { "name": "problem", "component": "textarea", "props": { "label": "Problem" }, "readOnly": true, "required": true, "value": "…" },
      { "name": "failing-methods", "component": "textarea", "props": { "label": "…" }, "readOnly": false, "required": true, "input": null }
    ],
    "files": [{ "path": "fields.json", "size": 812 }],
    "comments": [{ "id": "…", "field": "problem", "person": "ana", "text": "…", "at": "…" }],
    "reactions": [{ "person": "ana", "reaction": "request-revision", "roles": ["product"], "counts": true, "at": "…", "snapshot": { "failing-methods": "…" } }]
  },
  "round": { "state": "writing", "attempts": 0, "startedAt": "…", "attempt": 1, "attemptLimit": 3, "runner": "runner-b" },
  "rule": { "minPeople": 1, "roles": [], "counted": ["ana"], "missingRoles": [], "met": false },
  "callerRoles": ["product"],
  "history": [
    { "number": 1, "fields": [], "files": [], "inputs": [{ "person": "ana", "field": "…", "value": "…" }], "comments": [], "reactions": [] }
  ],
  "content": null,
  "actions": ["save-input", "comment", "request-revision"]
}
```

- `step.fields` names the fields the step declares in the flow run's copy of the flow, in order; a field of a version not in it was added by a round. `step.skills` holds the step's `start` and `revision` skill names, as in `GET /flows`.
- `selectionRevision` and `consideredFiles` identify the current selection on an open step and the approved selection on a finished step, without exposing hashes.
- `current`, each `history` entry and a version's `content` identify the files received at generation as `generationFiles`: an array of public file IDs, names, sizes and media types, empty for a known empty selection, or null for an unknown pre-upgrade selection. This is separate from the current or approved selection.
- `current` and each `history` entry carry `ran`, the model and thinking that wrote the version and the fallback's reason, `{ "model", "thinking", "fallback" }`, or null for a version no round wrote (added by [spec 018](../../018-workspace-models/contracts/models.md)).
- `current` is null while the step is waiting or before its first version. A field's `input` is the caller's own value of an input, or null; others' values never appear while the version is open. `reactions` holds each person's last reaction; its `snapshot` appears only on the caller's own.
- `round` is the current round when the step is `writing` or `failed`, with `problems` of the last invalid result when it failed; otherwise null. `attempts` counts the attempts spent before its current work item. From [spec 012](../../012-round-speed/spec.md), `startedAt` is when Studio created the round; `attempt` is the attempt running now across the round's work items, at least 1, and the attempts spent once it failed; `attemptLimit` is the round's three attempts; `runner` names the Runner that started the current attempt, from its `run.validated` fact, or is null while none has.
- `history` lists the earlier versions, oldest first, the same for everyone: every person's inputs, every comment and every reaction with its snapshot. On a finished step it also holds the approved version, with its comments and every reaction.
- A comment in `current` or `history` carries `anchor` only when one was recorded.
- `content`, on a finished step only: `{ "number", "approvals": [{ person, roles, counts, snapshot }] }`.
- `callerRoles` lists the roles the caller holds now in the workspace's teams, read live and never stored; it is empty for a person with no role and absent when the teams cannot be read. Older clients ignore it.
- `actions` is what the caller may do now: `save-input`, `comment`, `approve`, `request-revision`, `retry`. On skill-driven steps with any input, approval is refused and only `request-revision` is offered after the caller fills required inputs. On a skill-free step, approval is offered after required inputs are filled, and revision is never offered.

### `GET /flow-runs/{id}/steps/{step}/versions/{n}`

200 `{ "number", "fields": [Field with value], "files": [{ path, size }], "generationFiles": [{ id, name, size, mediaType }] | null }`. The generation selection has the same empty and unknown semantics as the step response.

### `GET /flow-runs/{id}/steps/{step}/versions/{n}/files/{path}`

200 with the file's bytes; `Content-Type` from the extension (`.json`, `.md`, `.html`, `.txt`, otherwise `application/octet-stream`).

### `PUT /flow-runs/{id}/steps/{step}/inputs/{field}`

Body `{ "version": n, "value": <JSON value, or null to clear> }`. 204. Studio validates a supplied value against the value descriptor copied into that version, under the [catalog contract](workspace.md#catalogyaml).

### `POST /flow-runs/{id}/steps/{step}/comments`

Body `{ "version": n, "field": string, "text": string (1 to 10000 characters) }`. 201 `{ "id": string }`.

NUL characters and unpaired surrogates in comment text return `invalid-request`.

The body may include `anchor: { data: <JSON object>, file?: <version-relative path> }`. See [anchor validation and compatibility](../../062-extensible-review/contracts/studio.md#comment).

### `POST /flow-runs/{id}/steps/{step}/reactions`

Body `{ "version": n, "reaction": "approve" | "request-revision", "selectionRevision"?: n }`. The revision identifies the selection shown; an omitted revision means zero for older clients. A stale selection is refused. 201 `{ "state": <the step's state after the reaction> }`. On a skill-driven step, a version with any editable field refuses `approve` with `inputs-require-review`; sending answers uses `request-revision`. A skill-free step accepts approval with inputs and refuses revision. A reaction with the same kind, roles, snapshot and selection as the caller's last one on the version records nothing and answers the step's state ([spec 011](../../011-reaction-feedback/spec.md)).

For a step marked `rollout: true`, approval also verifies the exact current `spec.md` and `rollout.json` against [the rollout contract](../../064-rollout-approval/contracts/rollout.md). Unavailable or invalid files refuse approval without recording a reaction.

### `POST /flow-runs/{id}/steps/{step}/retry`

Empty body. 202 `{ "state": "writing" }`.

### `GET /artifacts/{id}/updates`

`text/event-stream`. An `event: changed` with empty data after each change to the artifact; a comment line about every 15 seconds.

### Artifact events

`GET /artifacts/{id}/events` and `GET /artifacts/{id}/events/stream?after={position}` expose the reduced event history and resumable stream specified in [spec 022's API contract](../../022-studio-artifact-events/contracts/api.md).
