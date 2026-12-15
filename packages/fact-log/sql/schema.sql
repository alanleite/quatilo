-- The fact log's part of the Quatilo schema. `bun run db:prepare` applies it
-- inside the `quatilo` schema, first in the order of scripts/db-prepare.ts.
-- See specs/002-fact-log/data-model.md.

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
  -- Approvals come from people, even when the contract is bypassed (CI-003;
  -- spec 007, CI-001).
  constraint version_approved_by_person
    check (type <> 'version.approved' or actor_kind = 'person')
);

create index facts_artifact_idx on quatilo.facts (artifact, order_number);
create index facts_actor_idx on quatilo.facts (actor_kind, actor_id, order_number);
create index facts_flow_run_idx on quatilo.facts (flow_run, order_number);

-- Every statement that inserts facts takes the one write lock before its rows
-- get numbers, and keeps it until its transaction ends, so facts become
-- visible in the order of their numbers (CI-001).
create function quatilo.take_facts_write_lock() returns trigger
language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('quatilo.facts', 0));
  return null;
end $$;

create trigger facts_write_lock before insert on quatilo.facts
  for each statement execute function quatilo.take_facts_write_lock();

-- Facts are never changed or deleted (CI-002). Dropping the schema, which the
-- recreate command does, is the only way to remove them.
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

-- Who may do what (spec 007, research R7): both component users read and
-- append facts and move their own reader positions; only Studio's user may
-- insert an approval. The schema's owner and a superuser bypass row-level
-- security, so no component connects as either.
grant select, insert on quatilo.facts to quatilo_studio, quatilo_components;
grant select, insert, update on quatilo.reader_positions
  to quatilo_studio, quatilo_components;

alter table quatilo.facts enable row level security;
create policy facts_read on quatilo.facts for select
  to quatilo_studio, quatilo_components using (true);
create policy facts_by_studio on quatilo.facts for insert
  to quatilo_studio with check (true);
create policy facts_by_components on quatilo.facts for insert
  to quatilo_components with check (type <> 'version.approved');
