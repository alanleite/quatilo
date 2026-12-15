# Data model: The Orchestrator, up to the merge

## Execution run (aggregate)

One row of `quatilo.execution_runs`, its state a JSON document:

| Field | Meaning |
| ----- | ------- |
| `id` | UUID of the run |
| `artifact` | the artifact's id |
| `flowRun` | the flow run whose finish started the first run on the artifact; the envelope's flow run of every fact and work item of the run |
| `execution` | the copy of the execution taken at the start (id, version, name, restart roles, steps) |
| `cause` | `{ kind: "listener", listener, fact }` |
| `branch` | `quatilo/<artifact>` |
| `state` | `going`, `finished`, `cancelled`, `stopped` |
| `step` | index of the current step, while going |
| `waiting` | the current session step's work item, or null; or the merge state when the current step is `merge` |
| `returns` | per step id, how many times the run went back to it |
| `carried` | what failed, carried into the next dispatch, and whether that dispatch asks the Runner to update the branch first; null otherwise |
| `starts` | every step start: step, its ordinal, work item, started at, ended at, outcome (`done`, `failed`, `needs`), reason, need |
| `ended` | why it ended: a kind, a reason and, for needs, what is needed. A cancel's kind is `failed`, `needs`, `approval`, `limit`, `nothing-to-merge`, `merge-timeout`, `merge-refused` or `setup`; a stop's is `partial-merge` or `merge-unknown` |

## Merge state

| Field | Meaning |
| ----- | ------- |
| `startedAt` | when the merge step started, for its wait |
| `refusals` | refused merge calls so far |
| `pulls` | per service, fixed at the first observation: repository, number, url, the head observed, the head an update was asked at, `open`, `merging` or `merged`, the merge commit |

The merge state is created anew each time the run enters the merge step.

## Work item map

`quatilo.execution_work_items(work_item uuid primary key, execution_run uuid)`: the attempt end of a work item finds its run.

## State transitions

```text
start → going(step 0)
going(session step) + done      → going(next) | finished (last)
going(session step) + failed    → going(backTo) within the limit | cancelled
going(session step) + needs     → cancelled
going(merge) + all ready        → merging one at a time → finished
going(merge) + behind           → update branch → going(merge)
going(merge) + conflict/failing → going(backTo, update) within the limit | cancelled (past it)
going(merge, something merged) + conflict/failing/timeout/third refusal → stopped
going(merge, nothing merged) + third refusal → cancelled
going(merge) + unreachable → going(merge)
going(merge) + timeout          → cancelled | stopped (something merged)
going(merge) + merging unknown  → read: merged | merge again | stopped
any dispatch + approval refused → cancelled (stopped when something merged)
```

## Validation rules

- Listener: `version: 1`, `id`, `on: flow-run.finished`, `flow`, `do: [{ execute: <execution id> }]`, exactly one item.
- Execution: `version` integer, `id`, `name`, `restart.roles` (at least one), `steps` with unique ids, at most one `merge` step and it last; a session step has `session.skill` (present in the workspace), `session.model` (`provider/model`), `session.contextLimit`, optional `session.timeoutSeconds`; the merge step has `merge: { waitMinutes? }`; `onFail: { backTo, max? }` names an earlier step; limits as research R12.
- Service: `version: 1`, `id`, `repository`, `branch`, optional `dependsOn`; unique ids and repositories, known dependencies, no cycle.
