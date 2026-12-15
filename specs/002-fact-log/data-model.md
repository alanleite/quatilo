# Data Model: Fact Log

Every object lives in the PostgreSQL schema `quatilo` (research R3). The fact log's part of it is the plain SQL file `packages/fact-log/sql/schema.sql`, the first file in the recreate order (research R11); the decisions behind it are in `research.md` (R4 to R6). The SQL below is the design; the file in the package is the source of truth once it exists.

## `quatilo.facts`

One row per fact, never changed or deleted.

| Column | Type | Rule | Envelope field (spec 001) |
|--------|------|------|---------------------------|
| `order_number` | `bigint` | `generated always as identity`, primary key; gaps allowed | `order` |
| `id` | `uuid` | not null, unique (`facts_id_key`) | `id` |
| `type` | `text` | not null | `type` |
| `version` | `integer` | not null | `version` |
| `time` | `timestamptz` | not null; read back as ISO 8601 UTC with microseconds | `time` |
| `producer` | `text` | not null | `producer` |
| `actor_kind` | `text` | not null | `actor.kind` |
| `actor_id` | `text` | not null | `actor.id` |
| `artifact` | `text` | null when absent | `artifact` |
| `artifact_version` | `text` | null when absent | `artifactVersion` |
| `flow_run` | `text` | null when absent | `flowRun` |
| `caused_by` | `uuid` | null when absent | `causedBy` |
| `payload` | `jsonb` | not null | `payload` |

### Constraints and triggers

| Name | Rule | Requirement |
|------|------|-------------|
| `facts_id_key` | `unique (id)` | FR-003 |
| `plan_approved_by_person` | `check (type <> 'plan.approved' or actor_kind = 'person')` | FR-006 |
| `facts_write_lock` | `before insert … for each statement`: `pg_advisory_xact_lock(hashtextextended('quatilo.facts', 0))` | FR-010 |
| `facts_never_change` | `before update or delete … for each row`: raise `P0001` | FR-004 |
| `facts_never_truncate` | `before truncate … for each statement`: raise `P0001` | FR-004 |

### Indexes

FR-005: each index ends in `order_number` so the facts of one value come out in order:

| Name | Columns |
|------|---------|
| `facts_artifact_idx` | `(artifact, order_number)` |
| `facts_actor_idx` | `(actor_kind, actor_id, order_number)` |
| `facts_flow_run_idx` | `(flow_run, order_number)` |

## `quatilo.reader_positions`

One row per reader name.

| Column | Type | Rule |
|--------|------|------|
| `reader` | `text` | primary key, `check (reader <> '')` |
| `last_order` | `bigint` | not null, default `0`, `check (last_order >= 0)`; the order number of the last fact handled, 0 before the first |

No foreign key to `facts`: 0 is a valid position, and facts are never deleted.

## Schema definition (design)

```sql
create table quatilo.facts (
  order_number bigint generated always as identity primary key,
  id uuid not null,
  type text not null,
  version integer not null,
  time timestamptz not null,
  producer text not null,
  actor_kind text not null,
  actor_id text not null,
  artifact text,
  artifact_version text,
  flow_run text,
  caused_by uuid,
  payload jsonb not null,
  constraint facts_id_key unique (id),
  constraint plan_approved_by_person
    check (type <> 'plan.approved' or actor_kind = 'person')
);

create index facts_artifact_idx on quatilo.facts (artifact, order_number);
create index facts_actor_idx on quatilo.facts (actor_kind, actor_id, order_number);
create index facts_flow_run_idx on quatilo.facts (flow_run, order_number);

create function quatilo.take_facts_write_lock() returns trigger
language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('quatilo.facts', 0));
  return null;
end $$;

create trigger facts_write_lock before insert on quatilo.facts
  for each statement execute function quatilo.take_facts_write_lock();

create function quatilo.refuse_fact_change() returns trigger
language plpgsql as $$
begin
  raise exception 'facts are never changed or deleted' using errcode = 'P0001';
end $$;

create trigger facts_never_change before update or delete on quatilo.facts
  for each row execute function quatilo.refuse_fact_change();
create trigger facts_never_truncate before truncate on quatilo.facts
  for each statement execute function quatilo.refuse_fact_change();

create table quatilo.reader_positions (
  reader text primary key check (reader <> ''),
  last_order bigint not null default 0 check (last_order >= 0)
);
```

The recreate command runs `drop schema if exists quatilo cascade`, `create schema quatilo` and every package's SQL file in order, this one first, in one transaction (research R11).

## Notification

| Item | Value |
|------|-------|
| Channel | `quatilo_facts` |
| Payload | empty string; readers never read it |
| Sent by | the store's `append`, which `writeFacts` calls, in the writer's transaction; delivered only on commit, once per transaction |

## Event to row and back

- **Writing**: the written form of spec 001 maps field by field to the columns above; `actor` splits into `actor_kind` and `actor_id`; an absent optional field is stored as null. `order` is never written: a written-form event with `order` is already refused by the contract.
- **Reading**: the row becomes the read form: `order` is `Number(order_number)`, `time` is the UTC ISO string, `actor` is `{ kind, id }`, and null optional columns are left out, since the contract refuses `null` for them. The result goes through the contract's `readEvent` before any handler sees it.

## Errors

Expected failures are plain values made by functions (`factWriteRefused`, `readerStopped`) and recognized by type guards (`isFactWriteRefused`, `isReaderStopped`); `writeFacts` returns the first, `run()` resolves with the second, and nothing is thrown for them (research R13).

| Error | When | Carries |
|-------|------|---------|
| `FactWriteRefused` | the contract refuses an event; the type is a work type (`not-a-fact`); the id is already stored (`duplicate`). None of the call's facts is stored | `refusal`: the contract's `Refusal`, or `{ category: "not-a-fact" \| "duplicate", id, type }` |
| `ReaderStopped` | a stored fact is refused on read (`refused`); a handler throws, or leaves the transaction unusable, with an error that is not a lost connection (`handler-failed`) | `reason`, `reader`, `fact` (`order`, and `id`, `type`, `version` when readable), and `refusal` or `cause` |
