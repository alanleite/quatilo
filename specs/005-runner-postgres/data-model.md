# Data Model: The Runner on PostgreSQL

Every table lives in the `quatilo` schema, created by `bun run db:recreate` from the SQL files in `scripts/db-recreate.ts`'s `schemaFiles`, in this order: `packages/fact-log/sql/schema.sql` (unchanged), `packages/work-queue/sql/schema.sql` (new), `apps/runner/sql/schema.sql` (new). Until the first release the schema is recreated, never migrated (docs/architecture/decisions.md).

## Work item (`quatilo.work_items`, owned by `packages/work-queue`)

One row per enqueued item. The envelope columns are those of `quatilo.facts` (spec 002), so an item is traced the same way as a fact.

| Column | Type | Rule |
| ------ | ---- | ---- |
| `seq` | bigint, generated always as identity, unique | Claim order: the oldest first |
| `id` | uuid, primary key | The envelope's id; a repeated id is refused as a duplicate (FR-004); the Runner's `runId` (FR-002) |
| `type`, `version` | text, integer | A work type of `packages/contracts`, its current version when written |
| `time` | timestamptz | The envelope's time, given by the requester |
| `producer` | text | One of the type's owners (FR-001, FR-003) |
| `actor_kind`, `actor_id` | text | The envelope's actor |
| `artifact`, `artifact_version`, `flow_run`, `caused_by` | text, text, text, uuid, nullable | The envelope's optional fields; `session.run` requires `flow_run` |
| `payload` | jsonb | Validated by the type's schema before insert and after read |
| `enqueued_at` | timestamptz, default `clock_timestamp()` | The database's time of the insert |
| `state` | text, check in `waiting`, `claimed`, `completed`, `given-up` | See the state machine below |
| `attempt` | integer, default 0, check ≥ 0 | The current attempt's number; 0 before the first claim |
| `lease_ends_at` | timestamptz, nullable | The current attempt's lease; null unless `claimed` |
| `failed_attempts` | integer, default 0, check ≥ 0 | Attempts that failed or whose lease ran out (FR-010) |

Index: `(type, seq) where state in ('waiting', 'claimed')`, for the claim.

A statement trigger after insert calls `pg_notify('quatilo_work', '')`, which PostgreSQL delivers only when the transaction commits (FR-005). No trigger refuses updates or deletes (Q11); the facts record every end.

## Attempt (`quatilo.work_attempts`, owned by `packages/work-queue`)

| Column | Type | Rule |
| ------ | ---- | ---- |
| `item_id` | uuid, references `work_items(id)` | |
| `attempt` | integer | Primary key with `item_id`; 1, 2, 3… in claim order |
| `claimed_at` | timestamptz | The database's time of the claim |
| `lease_ends_at` | timestamptz | When its lease last ran to, updated on each renewal |
| `ended_at` | timestamptz, nullable | Null while it is the current attempt and not ended |
| `ending` | text, nullable, check in `completed`, `failed`, `lease-expired` | How it ended (FR-012) |
| `diagnostic` | text, nullable | The result's diagnostic on `failed`; null otherwise |

## State machine of an item

```text
waiting ──claim──▶ claimed ──finish(succeeded)──────────────────────────▶ completed
   ▲                  │
   │                  ├──finish(other outcome), counted < limit ──────────┐
   │                  ├──lease ran out, found by a claim, counted < limit ┤
   └──────────────────┴────────────────────────────────────────────────────┘
                      │
                      ├──finish(other outcome), counted ≥ limit ─────────▶ given-up
                      └──lease ran out, found by a claim, counted ≥ limit ▶ given-up
```

"Counted" is `failed_attempts` after adding the attempt that just failed or expired: with the default limit of 3, an item gets exactly three attempts.

- A claim takes the oldest item of the asked types that is `waiting`, or `claimed` with `lease_ends_at` before the database's time. For an expired one, the claim first ends its current attempt as `lease-expired` and counts it; if that reaches the limit, the item is `given-up` and the claim moves on to the next item, in the same transaction.
- A claim sets `state = claimed`, `attempt = attempt + 1`, `lease_ends_at = now + lease`, and inserts the attempt row.
- Finishing locks the item row and first reads the given attempt's row: one already ended `completed` or `failed`, which only a finish of that attempt can produce, answers `already`, with that attempt's recorded ending and diagnostic only, whatever happened to the item since (FR-009). Otherwise, renewing and finishing are refused unless `state = claimed`, `attempt` equals the given attempt and `lease_ends_at` is after the database's time (FR-008); an attempt ended `lease-expired` is refused, never `already`.
- Renewing and finishing take the row lock first and read `clock_timestamp()` in a later statement of the same transaction, so a wait behind another transaction's lock never validates against a time read before the wait.
- A claim and a renewal also return the time left on the lease, `lease_ends_at` minus the database's time, so the Runner keeps its lease with its own clock and never compares it with the database's (research R6).
- The decision of each transition is a pure function of `packages/work-queue/src/domain/`, given the row, the database's time, the attempt limit and the outcome; the adapter only locks, reads and writes.
- The attempt limit and the lease time are given by the caller on each claim and finish: the Runner passes its configuration (FR-007, FR-011).
- Lock order (FR-013): a transaction that changes an item and writes facts locks the item row first (`select … for update`, or `for update skip locked` in the claim) and writes its facts after, so the fact write lock is always taken last. No advisory lock is added, so spec 002's T048 stays open.

## Content (`quatilo.contents`, owned by `apps/runner`)

| Column | Type | Rule |
| ------ | ---- | ---- |
| `hash` | text, primary key, check `^sha256:[0-9a-f]{64}$` | The content's hash |
| `bytes` | bytea | The content |
| `size` | bigint, check ≥ 0 | Its length in bytes |

- Writing hashes the bytes, then `insert … on conflict (hash) do nothing` in one statement: content is stored once, and a name never holds partial content (FR-017).
- Reading selects the bytes and checks them against the hash: `found`, `missing` or `mismatch`; a database error is `failed`.

## `session.run` version 1 (owned by Studio and the Orchestrator)

The event type in `packages/contracts/src/domain/types/session-run.ts` changes in place (research R2):

- `owners: ["studio", "orchestrator"]`; the envelope's `producer` must be one of them.
- `requires: ["flowRun"]`, unchanged.
- Payload, a strict object without refinements, as event payloads must be:

```json
{
  "session": {
    "instructions": "…",
    "skill": "write-spec",
    "model": "opencode-go/<model>",
    "contextLimit": 200000,
    "timeoutSeconds": 1800
  },
  "artifacts": [
    { "name": "brief", "version": 2, "files": [{ "path": "brief.md", "hash": "sha256:…" }] }
  ],
  "input": { "comment": "…" }
}
```

The payload schema checks types, safe names and hash patterns; the rules a JSON Schema cannot state, such as two paths that differ only in letter case or a repeated artifact name, are checked by the Runner with the full step request schema, and a request it refuses fails the attempt with `request-invalid` (FR-024).

## The step request and the result (`packages/contracts/src/domain/runner/`)

- The step request loses `expectFields`. Its other fields are unchanged; the Runner builds it from a claimed item as `{ runId: item.id, attempt, ...payload }`.
- The result's `output` loses `fields`: `{ files: [{ path, hash, size }] }`.
- `runDiagnostics` gains `request-invalid`, outcome `failed`.

## Runner facts (owned by the Runner, version 1)

Every fact the Runner writes for an item has the envelope: a new id, the event's time, `producer: "runner"`, `actor: { kind: "component", id: "runner" }`, the item's `flowRun`, and `causedBy` the item's id.

**Run event facts.** Each run event the queue Runner can emit is a fact of the same type and payload as its standard output line, without `id` and `time`, which are in the envelope: `{ runId, attempt, …details }` (apps/runner/src/domain/events.ts). Written one per transaction, best effort (FR-018):

| Type | Details |
| ---- | ------- |
| `run.validated` | none |
| `run.refused` (new) | `problems: string[]`, the reasons of `request-invalid` |
| `run.waiting-for-place` | none |
| `run.place-taken` | `place` |
| `run.prepared` | `files` |
| `run.container-started` | `container` |
| `run.instructions-sent` | `sessionId`, `messageId`, `sends` |
| `run.permission-refused` | `kind`, `sessionId`, `requestId`, `refused` |
| `run.stopping` | `reason`: `timeout`, `cancelled`, `session-error` or `lease-lost` (new) |
| `run.evidence-stored` | `evidence`, `sessions`, `unreadable` |
| `run.container-removed` | `container`, `gone` |
| `run.output-collected` | `files` |
| `run.folder-left` (new) | `folder`, the run folder the Runner could not delete (T068) |
| `run.finished` | `outcome`, `diagnostic` |

`run.kept` stays a standard output event of `run-step` only: the queue Runner has no `--keep`, so it is not registered as a fact.

**The attempt fact, `run.attempt-ended`.** Written in the transaction that ends an attempt, with the queue's change, so it is never lost (FR-015, FR-016):

```json
{
  "runId": "<item id>",
  "attempt": 2,
  "ending": "result",
  "result": { "…": "the step result" },
  "item": "completed",
  "attempts": [
    { "attempt": 1, "ending": "failed", "diagnostic": "session-unreachable" },
    { "attempt": 2, "ending": "completed", "diagnostic": null }
  ]
}
```

- `ending`: `result` when the Runner finished the attempt, `lease-expired` when a claim found its lease run out; `result` is null for `lease-expired`.
- `item`: `waiting` when the item goes back to the queue, `completed` or `given-up` when it ended. A requester waits for the one fact of an item whose `item` is `completed` or `given-up` (CI-003).
- `attempts`: every attempt of the item and how it ended, present only when `item` is `completed` or `given-up`.

## Runner configuration (`apps/runner/src/domain/config.ts`)

The file of `--config`, strict as before, with these changes:

| Field | Change |
| ----- | ------ |
| `image` | Must be `<repository>@sha256:<64 hexadecimal characters>` (FR-026, T064) |
| `unreachableGraceSeconds` | Default 60 (T066) |
| `leaseSeconds` | New, default 120 (FR-007) |
| `renewSeconds` | New, default 30; twice it must be below `leaseSeconds` |
| `attemptLimit` | New, default 3 (FR-011) |
| `pollSeconds` | New, default 1 (FR-005) |

`run-step` ignores the four new fields.
