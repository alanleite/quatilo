# API change: tags and flow history

The authoritative contract is [`apps/studio/openapi.yaml`](../../../apps/studio/openapi.yaml).

- `GET /artifacts/{artifact}` and `GET /artifacts` return `tags`, the artifact's sorted tags.
- Each summary of `GET /v1/artifacts` returns `tags` and `finishedFlowRuns`, each `{ id, flow: { id, name, version }, finishedAt }`, in finishing order. `flowRun` is unchanged: the current or latest flow run, the active one when its `state` is `running`.
- `GET /v1/artifacts` takes `tag`, one tag in its normal form, and `finishedFlow`, one flow id; other text answers 400 `invalid-request`. A cursor is bound to both.
- `GET /flows` returns a flow's `tags` and a step's `tags: { apply, remove }` when declared.
- Artifact activity includes `artifact.tags-changed` with `flowRun`, `flow`, `step` when a step's end made the change, `added`, `removed` and `tags`.

## Fact

`artifact.tags-changed` v1, owned by Studio, actor the component `studio`, envelope `artifact` and `flowRun`, payload `{ flow, step?, added, removed, tags }`. Recorded only when the set changes: after `flow-run.started` at a run's start, after `step.finished` at a step's end.
