-- The Orchestrator's part of the Quatilo schema (specs/016-orchestrator/
-- data-model.md, research.md R4), applied by `bun run db:prepare` after
-- Studio's. Every id comes from the Orchestrator's Ids port and every time
-- from its Clock port.

-- One row per execution run; its whole state is one document, read whole.
create table quatilo.execution_runs (
  id uuid primary key,
  artifact text not null,
  state text not null check (state in ('going', 'finished', 'cancelled', 'stopped')),
  -- Whether the run is going in its merge step, which the merge watcher follows.
  in_merge boolean not null default false,
  started_at timestamptz not null,
  revision bigint not null check (revision >= 0),
  document jsonb not null
);

-- An artifact holds one run going or stopped for a person at a time.
create unique index execution_runs_holding_idx on quatilo.execution_runs (artifact)
  where state in ('going', 'stopped');
create index execution_runs_in_merge_idx on quatilo.execution_runs (started_at)
  where in_merge;

-- The run each session step's work item belongs to.
create table quatilo.execution_work_items (
  work_item uuid primary key,
  execution_run uuid not null references quatilo.execution_runs (id)
);

grant select, insert, update on quatilo.execution_runs, quatilo.execution_work_items
  to quatilo_components;
