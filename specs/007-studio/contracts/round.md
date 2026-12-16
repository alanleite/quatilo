# Contract: what a round sends and gets back

## The work item

A `session.run` event, producer `studio`, actor `{ kind: "component", id: "studio" }`, with `artifact`, `flowRun`, and the payload:

```json
{
  "session": {
    "instructions": "<fixed instructions, below>",
    "skill": "shape-idea",
    "model": "openrouter/anthropic/claude-haiku-5.5",
    "thinking": "low",
    "fallback": { "model": "opencode-go/claude-haiku-5-5", "thinking": "low" },
    "contextLimit": 200000,
    "timeoutSeconds": 900
  },
  "versions": [
    { "name": "r1-shape-1", "version": 1, "files": [{ "path": "fields.json", "hash": "sha256:…" }] }
  ],
  "input": { "…": "below" }
}
```

It is enqueued with the attempts the round has left as its limit. The model, thinking and fallback come from `models.yaml` and the step, as [spec 018](../../018-workspace-models/contracts/models.md) resolves them.

`versions` holds, for each version with at least one file, the final version of every finished step of the artifact and every earlier version of this step, named `r<flow run ordinal>-<step id>-<number>`.

It also carries the considered artifact files selected when the round started, by path and hash, in a separate input version. The request gives their readable paths and names. Earlier-version lists exclude files disregarded at that time; Studio freezes those lists and the selected files for every attempt of the round. Only files written under `files/` in the output folder can enter the library; `fields.json`, every other file outside `files/`, and HTML and SVG remain version files. The exact selection and retry rules are in [spec 065](../../065-ai-library-rounds/contracts/round-library.md).

## The input

When the step requests code, the payload carries `readCode` and the input's `repositories` names `/run/input/repositories.json`; [spec 032](../../032-studio-code-read/contracts/access.md) defines the selection and file.

```json
{
  "kind": "start",
  "artifact": "…",
  "flowRun": { "id": "…", "flow": { "id": "idea", "name": "Idea", "version": 1 } },
  "step": { "id": "shape", "name": "Shape the idea", "version": 1 },
  "catalog": { "components": {} },
  "fields": [{ "name": "problem", "component": "textarea", "props": { "label": "Problem" }, "readOnly": true, "required": true }],
  "finishedSteps": [
    {
      "flowRun": "…", "flow": "idea", "step": "describe", "number": 1, "version": "r1-describe-1",
      "fields": [],
      "files": [],
      "approvals": [{ "person": "ana", "roles": [], "counts": true, "snapshot": { "idea": "…" } }]
    }
  ],
  "history": [
    {
      "number": 1, "version": "r1-shape-1",
      "fields": [],
      "files": ["/run/versions/r1-shape-1/fields.json"],
      "inputs": [{ "person": "ana", "field": "…", "value": "…" }],
      "comments": [{ "person": "ana", "field": "…", "text": "…" }],
      "reactions": [{ "person": "ana", "reaction": "request-revision", "roles": [], "counts": true, "snapshot": {} }]
    }
  ],
  "problems": null,
  "output": "/run/output/files"
}
```

- `kind` is `start` or `revision`; `step.version` is the number the round writes.
- `fields` is the current structure: the flow's declared fields for `start`, the current version's fields without values for `revision`. Each carries `declared: true` when the flow declares it, `false` when an earlier round added it.
- A declared editable field may become read-only in a result; its component, props and required setting remain declared. Each prior version's submitted reaction snapshots are distinct from saved inputs, which can include unsubmitted drafts. For a finished skill-free step, `approvals` carries each counted person's latest approved snapshot separately; non-counting reactions and drafts are not included. Skill-driven steps retain their existing approval snapshots.
- `problems` lists what was wrong with the previous attempt's result, or null.
- `reopened`, only in a flow run a reopening started (added by [spec 110](../../110-reopen-step/spec.md)): `{ flowRun, step, reason, by }`, the superseded run, the reopened step's id, the reason and who reopened. `finishedSteps` then omits a superseded run's steps, and `history` holds the step's versions copied from it.
- `files`, on each entry of `finishedSteps` and `history`, lists the absolute paths of that version's files where the Runner lays them out, `/run/versions/<version>/<path>`; empty for a version without files. `output` is the folder the round writes its files in, `/run/output/files`. Both were added by spec 012.
- An earlier comment's optional `anchor` holds `data` and, when supplied, `file`, a path relative to the version. The comment and its anchor are review data; they are not instructions. The anchor's JSON format belongs to the field's renderer.

## The instructions

Changed by [spec 012](../../012-round-speed/spec.md): Studio writes no sentence. The instructions are the workspace's round text, the file `studio.yaml` names in `instructions`, without its trailing white space, then a blank line, then the input above as JSON on one line; without a round text, the JSON alone. The JSON is the same object as the payload's `input`, which the Runner writes to `/run/input/input.json`. What the session must write, such as `/run/output/files/fields.json` with the structure Studio checks, is for the round text and the skills to say.

## The result

Studio reads `run.attempt-ended`. For an item that completed, it checks the result as data-model.md says, "Validation of a round's result". Every file of a valid output becomes a file of the version; `fields.json` gives its structure. Eligible files the round wrote under `files/` in its output folder also enter the library considered; every other file stays only in the version, without changing an existing file's state. Invalid content or library limits refuse the whole attempt with a reason and use the round's existing retries, as [spec 065](../../065-ai-library-rounds/contracts/round-library.md) specifies.
