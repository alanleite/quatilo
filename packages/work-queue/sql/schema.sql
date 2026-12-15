-- The work queue's part of the Quatilo schema, applied by `bun run
-- db:prepare` after the fact log's. See specs/005-runner-postgres/data-model.md.

create table quatilo.work_items (
  seq bigint generated always as identity unique,
  id uuid primary key,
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
  enqueued_at timestamptz not null default clock_timestamp(),
  state text not null default 'waiting'
    check (state in ('waiting', 'claimed', 'completed', 'given-up')),
  attempt integer not null default 0 check (attempt >= 0),
  lease_ends_at timestamptz,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  -- A requester's own limit, below the taker's (docs/architecture/communication.md).
  attempt_limit integer check (attempt_limit > 0),
  constraint work_items_lease check ((state = 'claimed') = (lease_ends_at is not null))
);

-- The claim reads the oldest claimable item of the asked types.
create index work_items_claim_idx on quatilo.work_items (type, seq)
  where state in ('waiting', 'claimed');

create table quatilo.work_attempts (
  item_id uuid not null references quatilo.work_items (id),
  attempt integer not null check (attempt > 0),
  claimed_at timestamptz not null,
  lease_ends_at timestamptz not null,
  ended_at timestamptz,
  ending text check (ending in ('completed', 'failed', 'lease-expired')),
  diagnostic text,
  -- Who claimed the attempt, as the claimer gave it; set by the claim and never
  -- changed. Null only on attempts claimed before claimers were recorded.
  claimed_by text check (claimed_by <> ''),
  primary key (item_id, attempt),
  constraint work_attempts_ended check ((ended_at is null) = (ending is null))
);

-- Wakes waiting takers; PostgreSQL delivers it only when the insert commits.
create function quatilo.notify_work() returns trigger
language plpgsql as $$
begin
  perform pg_notify('quatilo_work', '');
  return null;
end $$;

create trigger work_items_notify after insert on quatilo.work_items
  for each statement execute function quatilo.notify_work();

-- Studio and the Orchestrator enqueue; the Runner claims, renews and finishes
-- (spec 007, research R7).
grant select, insert, update on quatilo.work_items, quatilo.work_attempts
  to quatilo_studio, quatilo_components;
