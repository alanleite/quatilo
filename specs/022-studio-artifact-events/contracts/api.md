# Artifact events API

Authentication, artifact visibility and errors follow the existing Studio API. An unknown artifact returns 404.

- `GET /artifacts/{id}/events` returns `{events, position}`. `position` is the last delivered event's decimal position or `"0"`.
- `GET /artifacts/{id}/events/stream?after=<position>` streams the same events strictly after the supplied nonnegative decimal position as SSE, each with an `id` equal to its position and JSON data. Event positions are strictly positive; zero is only the empty cursor. The client resumes from its last applied position. Invalid positions are refused. The stream checks its token before sending events and closes on expiry or revocation. Polling the projection ensures events committed between GET and stream connection remain available.

Common fields: `position`, `type`, `time`, `artifact`. Studio facts add `flowRun` when present and, when the actor is a person, `person`.

| Type | Additional public fields |
| --- | --- |
| `artifact.title-changed` | `person`, `title` |
| `flow-run.started` | `flow` (id, name, version) |
| `version.recorded` | `step`, `number` |
| `version.approved`, `version.revision-requested` | `step`, `number` |
| `round.failed` | `step` |
| `step.finished` | `step`, `number` |
| `flow-run.finished` | `flow` |
| `execution-run.started` | `executionRun`, `execution` (id, name, version) |
| `execution-step.started` | `executionRun`, `step`, `start`, `workItem` |
| `execution-step.ended` | `executionRun`, `step`, `start`, `outcome`, `need` |
| `execution-step.sent-back` | `executionRun`, `from`, `to`, `returns`, `max` |
| `execution-review.wait-changed` | `executionRun`, `waiting` |
| `run.pull-request-ready` | `flowRun`, `runId`, `service`, `number`, `url`, `opened`, `executionRun` when its work item identifies one execution |
| `pull-request.branch-updated` | `executionRun`, `service`, `repository`, `number`, `url` |
| `pull-request.merged` | same as branch-updated plus `commit` |
| `execution-run.cancelled` | `executionRun`, `kind`, `need` |
| `execution-run.stopped` | `executionRun`, `kind`, `reason`, `merged` |
| `execution-run.resolution-requested` | `executionRun`, `execution`, `note`, `person`, `factId` |
| `execution-run.resolution-rejected` | `executionRun`, `request`, `reason` |
| `execution-run.resolved` | `executionRun`, `request` |
| `execution-run.finished` | `executionRun`, `merged` |

All other event types and fields are excluded, in particular other free-text reasons, snapshots, file names, content and content-store hashes. The stop and rejection reasons and resolution note listed above are included. A Git commit identifier is allowed only as the `commit` field of `pull-request.merged`; it is not a content-store hash.
