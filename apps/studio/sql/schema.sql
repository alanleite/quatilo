-- Studio's part of the Quatilo schema (specs/007-studio/data-model.md),
-- applied by `bun run db:prepare` after the content store's. Every id comes
-- from Studio's Ids port and every time from its Clock port.

create table quatilo.accounts (
  username text primary key check (username ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  password_hash text not null,
  created_at timestamptz not null
);

-- Only a token's SHA-256 is kept.
create table quatilo.session_tokens (
  token_hash text primary key,
  username text not null,
  expires_at timestamptz not null
);

create table quatilo.artifacts (
  id uuid primary key,
  created_by text not null,
  created_at timestamptz not null,
  title text,
  title_edited_by_person boolean not null default false,
  -- Grows with every change under the artifact; the updates stream follows it.
  revision bigint not null default 0,
  -- Set while a flow run is going: one at a time.
  current_flow_run uuid,
  -- Set while the artifact is archived, with who archived it; never while a
  -- flow run is going.
  archived_at timestamptz,
  archived_by text,
  check ((archived_at is null) = (archived_by is null)),
  check (archived_at is null or current_flow_run is null)
);

create table quatilo.flow_runs (
  id uuid primary key,
  artifact uuid not null references quatilo.artifacts (id),
  ordinal integer not null check (ordinal > 0),
  -- The copy of the flow the run uses to the end.
  flow jsonb not null,
  state text not null check (state in ('running', 'finished')),
  current_step integer not null check (current_step >= 0),
  started_by text not null,
  started_at timestamptz not null,
  finished_at timestamptz,
  unique (artifact, ordinal)
);

create table quatilo.steps (
  flow_run uuid not null references quatilo.flow_runs (id),
  step_index integer not null check (step_index >= 0),
  state text not null
    check (state in ('waiting', 'writing', 'open', 'failed', 'finished')),
  current_version integer,
  current_round uuid,
  primary key (flow_run, step_index)
);

create table quatilo.rounds (
  seq bigint generated always as identity unique,
  id uuid primary key,
  flow_run uuid not null references quatilo.flow_runs (id),
  step_index integer not null,
  kind text not null check (kind in ('start', 'revision')),
  state text not null check (state in ('writing', 'recorded', 'failed')),
  attempts_used integer not null check (attempts_used between 0 and 3),
  created_at timestamptz not null
);

create table quatilo.round_items (
  seq bigint generated always as identity unique,
  work_item uuid primary key,
  round uuid not null references quatilo.rounds (id),
  attempt_limit integer not null check (attempt_limit between 1 and 3),
  ending text check (ending in ('recorded', 'invalid', 'given-up')),
  attempts integer,
  problems jsonb,
  -- The attempt a Runner started and its name, from its run.validated fact (spec 012).
  attempt integer check (attempt > 0),
  runner text check (runner <> '')
);

create table quatilo.versions (
  flow_run uuid not null references quatilo.flow_runs (id),
  step_index integer not null,
  number integer not null check (number > 0),
  round uuid references quatilo.rounds (id),
  recorded_at timestamptz not null,
  -- The model and thinking the round's session ran on (specs/018-workspace-models).
  ran jsonb,
  primary key (flow_run, step_index, number)
);

create table quatilo.version_fields (
  flow_run uuid not null,
  step_index integer not null,
  number integer not null,
  name text not null,
  position integer not null,
  component text not null,
  props jsonb not null,
  -- Copied from the catalog when the version is recorded, so the version
  -- never needs the catalog again.
  value_type jsonb not null,
  read_only boolean not null,
  required boolean not null,
  value jsonb,
  primary key (flow_run, step_index, number, name),
  foreign key (flow_run, step_index, number)
    references quatilo.versions (flow_run, step_index, number)
);

create table quatilo.version_files (
  flow_run uuid not null,
  step_index integer not null,
  number integer not null,
  path text not null,
  hash text not null,
  size bigint not null check (size >= 0),
  primary key (flow_run, step_index, number, path),
  foreign key (flow_run, step_index, number)
    references quatilo.versions (flow_run, step_index, number)
);

create table quatilo.inputs (
  flow_run uuid not null,
  step_index integer not null,
  number integer not null,
  field text not null,
  person text not null,
  value jsonb not null,
  saved_at timestamptz not null,
  primary key (flow_run, step_index, number, field, person),
  foreign key (flow_run, step_index, number)
    references quatilo.versions (flow_run, step_index, number)
);

create table quatilo.comments (
  seq bigint generated always as identity primary key,
  id uuid not null unique,
  flow_run uuid not null,
  step_index integer not null,
  number integer not null,
  field text not null,
  person text not null,
  text text not null,
  created_at timestamptz not null,
  foreign key (flow_run, step_index, number)
    references quatilo.versions (flow_run, step_index, number)
);

create table quatilo.reactions (
  seq bigint generated always as identity primary key,
  id uuid not null unique,
  flow_run uuid not null,
  step_index integer not null,
  number integer not null,
  person text not null,
  kind text not null check (kind in ('approve', 'request-revision')),
  roles text[] not null,
  counts boolean not null,
  snapshot jsonb not null,
  created_at timestamptz not null,
  foreign key (flow_run, step_index, number)
    references quatilo.versions (flow_run, step_index, number)
);

create index flow_runs_artifact_idx on quatilo.flow_runs (artifact, ordinal);
create index round_items_round_idx on quatilo.round_items (round);

create table quatilo.artifact_events (
  position bigint primary key check (position > 0),
  artifact text not null,
  event jsonb not null
);
create index artifact_events_artifact_idx on quatilo.artifact_events (artifact, position);
grant select, insert on quatilo.artifact_events to quatilo_studio;

grant select, insert, update on quatilo.accounts, quatilo.session_tokens,
  quatilo.artifacts, quatilo.flow_runs, quatilo.steps, quatilo.rounds,
  quatilo.round_items, quatilo.versions, quatilo.version_fields,
  quatilo.version_files, quatilo.inputs, quatilo.comments, quatilo.reactions
  to quatilo_studio;
