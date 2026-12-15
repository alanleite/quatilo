# Data model: A flow requires other flows

No table changes. Everything below is in the workspace's files or derived when read.

## Flow (workspace file)

Gains `requires`: a list of flow ids (safe names of at most 48 characters, none repeated), optional, `[]` when absent. Valid only when every id is a flow that loads and the requirements form no cycle (research R3).

## Flow copy (in a flow run)

The flow as it was when the run started, `requires` included. A copy from before `requires` reads as `requires: []`. Nothing decides on a copy's `requires`.

## Artifact's flows (derived)

`{ id, name, finished }` per flow id that has a flow run on the artifact, in the order of its first run: `name` from the latest run's copy, `finished` true when any of its runs finished.

## Start option (derived, one artifact)

`{ id, name, canStart }` per loaded flow, in the order `GET /flows` lists them; when `canStart` is false, `reason: { code, message, missing? }`:

| Code | When | `missing` |
| ---- | ---- | --------- |
| `flow-run-going` | The artifact has a flow run going | absent |
| `flow-already-ran` | The artifact has a flow run of this flow id, going or finished (a going one answers `flow-run-going` first) | absent |
| `requirements-unmet` | A required flow id has no finished flow run on the artifact | The ids without one, in `requires` order |

## Start rule

`startRefusal(flow, artifact)`:

1. `artifact` with a flow run going → `flow-run-going`.
2. `artifact` with a flow run of the same flow id → `flow-already-ran`.
3. `artifact` null and `flow.requires` not empty → `requirements-unmet`, every required id missing, a message saying the flow needs an artifact where they finished.
4. Some required id without a finished run on `artifact` → `requirements-unmet` with those ids.
5. Otherwise null: the flow can start.
