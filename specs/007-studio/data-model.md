# Data model: The Studio, first delivery

## Tables

Studio's tables live in `apps/studio/sql/schema.sql`, owned by `quatilo_owner`; `quatilo_studio` gets `select, insert, update` on each, `delete` on none. Every id is a UUID from the Ids port; every time comes from the Clock port.

| Table | Columns | Notes |
| ----- | ------- | ----- |
| `accounts` | `username` text primary key, `password_hash` text, `created_at` | Username: 1 to 64 of `[a-z0-9._-]`, starting with a letter or digit |
| `session_tokens` | `token_hash` text primary key, `username` references `accounts`, `expires_at` | The token is 32 random bytes in hexadecimal; only its SHA-256 is stored |
| `artifacts` | `id` primary key, `created_by`, `created_at`, `revision` bigint, `current_flow_run` uuid null | `current_flow_run` is set while a flow run is going; `revision` grows with every change under the artifact |
| `flow_runs` | `id` primary key, `artifact` references `artifacts`, `ordinal` int, `flow` jsonb, `state` (`running`, `finished`), `current_step` int, `started_by`, `started_at`, `finished_at` | `flow` is the copy of the validated flow; unique (`artifact`, `ordinal`) |
| `steps` | (`flow_run`, `step_index`) primary key, `state` (`waiting`, `writing`, `open`, `failed`, `finished`), `current_version` int null, `current_round` uuid null | One row per step of the flow, written when the flow run starts |
| `rounds` | `id` primary key, `flow_run`, `step_index`, `kind` (`start`, `revision`), `state` (`writing`, `recorded`, `failed`), `attempts_used` int, `created_at` | One AI writing of one version; asking again after a failed round creates a new round, with `attempts_used` 0 and the same kind |
| `round_items` | `work_item` uuid primary key, `round` references `rounds`, `attempt_limit` int, `ending` (`recorded`, `invalid`, `given-up`) null, `attempts` int null, `problems` jsonb null | One `session.run` work item of a round, and how it ended |
| `versions` | (`flow_run`, `step_index`, `number`) primary key, `round` uuid null, `recorded_at` | Never updated |
| `version_fields` | (`flow_run`, `step_index`, `number`, `name`) primary key, `position` int, `component`, `props` jsonb, `value_type` jsonb, `read_only` bool, `required` bool, `value` jsonb null | The structure, with the value's type copied from the catalog when the version is recorded, so the version never needs the catalog again |
| `version_files` | (`flow_run`, `step_index`, `number`, `path`) primary key, `hash`, `size` | Hashes never leave Studio |
| `inputs` | (`flow_run`, `step_index`, `number`, `field`, `person`) primary key, `value` jsonb, `saved_at` | Replaced while the version is open |
| `comments` | `seq` identity primary key, `id` uuid unique, `flow_run`, `step_index`, `number`, `field`, `person`, `text`, `created_at` | Never updated |
| `reactions` | `seq` identity primary key, `id` uuid unique, `flow_run`, `step_index`, `number`, `person`, `kind` (`approve`, `request-revision`), `roles` text[], `counts` bool, `snapshot` jsonb, `created_at` | The last one per person and version counts |

The fact log's `reader_positions` holds Studio's position under the reader name `studio`.

## Other packages' tables

- `quatilo.work_items` gains `attempt_limit integer null check (attempt_limit > 0)`.
- `quatilo.contents` moves unchanged to `packages/content-store/sql/schema.sql`.
- Grants: `quatilo.facts` and `reader_positions`: select, insert (and update on positions) for both users; `work_items` and `work_attempts`: select, insert, update for both users; `contents`: select for `quatilo_studio`, select and insert for `quatilo_components`.
- Row-level security on `quatilo.facts` (research R7).

## The aggregate

The artifact, with every flow run on it, locked by its row while a decision runs (research R1):

```text
Artifact
  id, createdBy, createdAt, currentFlowRun
  runs[]: FlowRun

FlowRun
  id, artifact, ordinal, state, currentStep, flow (copy)
  steps[]: { index, id, state, currentVersion, currentRound }
  versions[]: { stepIndex, number, round, fields[], files[] }
  inputs[]: { stepIndex, number, field, person, value }
  comments[]: { id, stepIndex, number, field, person, text, at }
  reactions[]: { seq, stepIndex, number, person, kind, roles[], counts, snapshot, at }
  rounds[]: { id, stepIndex, kind, state, attemptsUsed, items[] }
```

A decision returns `{ changes, facts, work }`:

- `changes`: `insert-version`, `set-step`, `set-flow-run`, `upsert-input`, `insert-comment`, `insert-reaction`, `insert-round`, `set-round`, `insert-round-item`, `set-round-item`, `touch-artifact`.
- `facts`: written events of Studio's types.
- `work`: `session.run` events, each with the attempt limit of its round.

## Step states

```text
waiting --(previous step finished, or first step)--> writing   (start skill)
waiting --(previous step finished, or first step)--> open      (no start skill: version 1 from the declared fields)
writing --(valid result recorded)--> open
writing --(attempts spent)--> failed
failed  --(a person asks again)--> writing
open    --(rule met, a counted revision request)--> writing
open    --(rule met, every counted reaction an approval)--> finished
```

A flow run is `running` until its last step finishes, then `finished`; the artifact's `current_flow_run` goes back to null in the same transaction.

## Rule

```text
counts(reaction)  = rule.roles is empty, or reaction.roles ∩ rule.roles is not empty
counted           = the last reaction of each person on the current version, where counts
met               = |counted| >= rule.minPeople and every role in rule.roles is in ⋃ counted.roles
outcome when met  = revision if any counted reaction requests one, otherwise finished
```

## Validation of a round's result

In order, each problem named, all problems returned together:

1. The round is the step's current round and the step is writing; otherwise the result is ignored, with nothing recorded (not a problem).
2. Every file hash is in the content store; a problem names the file's path, never its hash.
3. Exactly one file is named `fields.json`, and its content is JSON matching `{ fields: [...] }` strictly.
4. Each field: a safe name, unique; a component of the catalog; only that component's props, without the value prop, each of its type, every required prop present; `readOnly` and `required` booleans; a value only on a read-only field, of the component's value type; a required read-only field has a non-empty value.
5. Every field the flow declares for the step is present with the same component, props, `readOnly` and `required`. A field an earlier round added may be kept, changed or dropped.

Empty means absent, `null`, an empty string or an empty list.
