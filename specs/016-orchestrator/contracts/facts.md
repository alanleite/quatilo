# Contract: facts

## The Orchestrator's facts

Each is owned by `orchestrator`, version 1, actor `component/orchestrator`, with `artifact` and `flowRun` in the envelope; `causedBy` names the fact or work item it answers when there is one. Every payload holds `executionRun`, the run's UUID.

| Type | Payload besides `executionRun` |
| ---- | ------------------------------ |
| `execution-run.started` | `execution: { id, name, version }`, `branch`, `cause: { kind: "listener", listener }` |
| `execution-step.started` | `step`, `start` (its ordinal in the run), `workItem` (null for `merge`), `prepare` (`continue`, `update`, `from-scratch`, null for `merge`) |
| `execution-step.ended` | `step`, `start`, `outcome` (`done`, `failed`, `needs`), `reason` (null for done), `need` (null unless needs) |
| `execution-step.sent-back` | `from`, `to`, `reason`, `returns`, `max` |
| `execution-review.wait-changed` | `waiting` (boolean) |
| `execution-rollout.wait-changed` | `pending: { kind: "resource-check" \| "external-merge", reason }` or null when a new valid check clears a resource hold |
| `pull-request.branch-updated` | `service`, `repository`, `number`, `url` |
| `pull-request.merged` | `service`, `repository`, `number`, `url`, `commit`; `outside` with `by` and `at`, each nullable, when a person merged it on the code host (added by [spec 112](../../112-merged-outside/spec.md)) |
| `pull-request.closed-outside` | `service`, `repository`, `number`, `url`, `by`, `at`, each of the last two nullable: a person closed it on the code host without merging (added by [spec 112](../../112-merged-outside/spec.md)) |
| `pull-request.closed` | `service`, `repository`, `number`, `url`, `branchDeleted`; caused by the `step.reopened` fact; `executionRun` is the artifact's latest execution run (added by [spec 110](../../110-reopen-step/spec.md)) |
| `execution-run.cancelled` | `kind` (`failed`, `needs`, `limit`, `approval`, `nothing-to-merge`, `merge-timeout`, `merge-refused`, `setup`), `reason`, `need` (null unless needs) |
| `execution-run.stopped` | `kind` (`partial-merge`, `merge-unknown`), `reason`, `merged` (services merged) |
| `execution-run.resolved` | `request` (the person's resolution request fact id) |
| `execution-run.resolution-rejected` | `request` (fact id), `reason`; a missing run has no `flowRun` envelope |
| `execution-run.finished` | `merged` (services merged, in order) |
| `launch.admission-requested` | `approved` (flow run, flow, step, version and both hashes), `pulls` (service, repository, number, head and merge commit) |

For a rollout hold, Studio's `execution-run.resolution-requested` uses `causedBy` to identify the current non-null `execution-rollout.wait-changed` fact. The Orchestrator acknowledges only a matching hold and ends the execution without merging or admitting launch. There is no appended wait-clear fact on acknowledgement; `execution-run.resolved` ends the hold in Studio.

## Studio's `step.finished`

Gains an optional `files: [{ path, hash }]`: the files of the finished version. Facts written before it have none; a version without files is never handed to a session.

An optional `rollout: true` marks a finished step requiring the approved pair. The admission fact is written with completion only after the checks in [spec 064](../../064-rollout-approval/contracts/rollout.md).
