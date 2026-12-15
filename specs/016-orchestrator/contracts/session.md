# Contract: the session the Orchestrator asks for, and its outcome

## The `session.run` work item

The Orchestrator resolves the primary model, optional thinking and fallback from `models.yaml` and the session step through the shared rule of spec 018 at each dispatch.

Envelope: `producer: orchestrator`, actor `component/orchestrator`, `artifact`, `flowRun` (the run's flow run), `causedBy` the fact the dispatch answered when there is one. Attempt limit: the Runner's (null).

```json
{
  "session": {
    "instructions": "…fixed text, below…",
    "skill": "implement-plan",
    "model": "openrouter/vendor/model",
    "contextLimit": 200000,
    "timeoutSeconds": 1800
  },
  "versions": [
    { "name": "change-spec", "version": 2, "files": [{ "path": "fields.json", "hash": "sha256:…" }] },
    { "name": "change-plan", "version": 1, "files": [{ "path": "fields.json", "hash": "sha256:…" }] }
  ],
  "input": {
    "execution": { "id": "implement", "name": "Implement the approved plan", "run": "<uuid>" },
    "step": "implement",
    "artifact": "<artifact id>",
    "branch": "quatilo/<artifact id>",
    "sentBack": { "from": "validate", "reason": "…", "returns": 1, "max": 3 },
    "notes": []
  },
  "code": { "branch": "quatilo/<artifact id>", "prepare": "continue" }
}
```

- `versions`: every finished flow step of the artifact, named `<flow>-<step>`, in the order the steps finished.
- `session.preview`: when the session step declares preview ports, forward them unchanged; otherwise omit the field. See [spec 077](../../077-runner-preview/contracts/session-preview.md).
- A finished step's approved library selection accompanies its version files at `library/<file-id>/<first-name>`, with the hashes from its immutable completion fact. The Orchestrator compares those hashes and the selection revision with the counted person reactions before dispatch; later library changes do not change that selection. Pre-library facts represent an empty selection.
- When earlier starts produced files, `versions` also carries `execution` version 1, with each output at `<step>/<start>/<path>` and its hash. The start is the run-wide step-start ordinal, not a queue attempt. All files, including `outcome.json`, are included; a new execution has none.
- `input.sentBack`: null unless the step runs after a return.
- `input.notes`: the notes of requests to run the execution again, in order; always empty in this delivery.
- `code.prepare`: `continue`; `update` after a conflict or a failing check sent the run back from `merge`; `from-scratch` is reserved for a request to run again from scratch (later spec).
- The `code` part is spec 015's (`specs/015-runner-repositories/contracts/step-request.md` on its branch), with the same names: `branch` and `prepare`, whose values are the three above.

### The instructions

> Run the skill `<skill>` for the step `<step>` of the execution `<name>` on this artifact. The request is in `/run/input/input.json`, the approved versions are under `/run/versions/`, and earlier execution files, when present, are under `/run/versions/execution/<step>/<start>/`. The repositories the Runner prepared for this step are listed in `/run/input/repositories.json`, each in its folder under `/run/repos/`; work only by editing their files, never with Git. When you end, write `/run/output/files/outcome.json` with one of: `{"outcome": "done"}`; `{"outcome": "failed", "reason": "<what did not reach its result, and why>"}`; `{"outcome": "needs", "need": "decision" | "input" | "plan-change", "reason": "<what you need>"}`.

## `outcome.json`

At the root of the output files. Strict:

| Field | Rule |
| ----- | ---- |
| `outcome` | `done`, `failed` or `needs` |
| `reason` | a non-empty string, required for `failed` and `needs`, refused for `done` |
| `need` | `decision`, `input` or `plan-change`, required for `needs` only |

A missing file, content that is not JSON, any other shape, a result that did not succeed, or a work item given up, is a failure whose reason says which.
