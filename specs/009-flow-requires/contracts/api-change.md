# Contract change: the Studio API

Changes to [spec 007's API contract](../../007-studio/contracts/api.md), which is updated in place.

## Errors

A new 409 code, `flow-already-ran`: the artifact already has a flow run of this flow, going or finished (a going one answers `flow-run-going` first); a flow runs at most once on an artifact.

A new 409 code, `requirements-unmet`: the flow requires flows that have no finished flow run on the artifact, or the start names no artifact and the flow has requirements. `problems` lists the missing flow ids.

## `GET /flows`

Each `Flow` gains `requires: [string]`, the ids of the flows it requires; empty when it requires none. A flow with requirements starts only on an existing artifact.

## `POST /flow-runs`

Refused with `flow-run-going` when the artifact has a flow run going, then with `flow-already-ran` when the artifact has a flow run of this flow, then with `requirements-unmet` when the flow has requirements and no `artifact` is named, or when a required flow has no finished flow run on the artifact.

## `GET /artifacts` and `GET /artifacts/{id}`

Every `Artifact` gains `flows: [{ id, name, finished }]`: each flow that has a flow run on the artifact, in the order it first ran, with the name of its latest run and whether any of its runs finished.

`GET /artifacts/{id}` also answers `startable`: every flow of `GET /flows`, in its order, with whether it can start on this artifact now:

```json
"startable": [
  { "id": "change", "name": "Change", "canStart": false,
    "reason": { "code": "requirements-unmet", "message": "change requires idea to finish on this artifact first", "missing": ["idea"] } },
  { "id": "idea", "name": "Idea", "canStart": true }
]
```

`reason.code` is the code `POST /flow-runs` would answer: `flow-run-going`, `flow-already-ran` or `requirements-unmet`, the latter with `missing`. `startable` is empty when the workspace's flows cannot be read.
