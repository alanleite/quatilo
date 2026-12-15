# Contract change: the Studio API

Two additions to [spec 007's API contract](../../007-studio/contracts/api.md), which is updated in place:

`GET /flow-runs/{id}/steps/{step}` answers, in `step`, `fields`: the names of the fields the step declares in the flow run's copy of the flow, in the flow's order; and `skills`: `{ start?, revision? }`, the skill names the step declares, as `GET /flows` gives them.

```json
"step": { "id": "shape", "name": "Shape the idea", "state": "open", "fields": ["problem", "audience", "value"], "skills": { "start": "shape-idea", "revision": "reshape-idea" } }
```

A field of a version whose name is not in `step.fields` was added by a round. A step without `skills.revision` takes no revision request. Nothing else changes.

The current and historical version screens read `spec.md` and `rollout.json` through the authenticated version-file endpoint when those paths occur in that version. Loading and failures are visible; a response for another version or session does not replace the current view. See [spec 064](../../064-rollout-approval/contracts/rollout.md).
