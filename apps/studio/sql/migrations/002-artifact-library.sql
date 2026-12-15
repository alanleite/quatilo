alter table quatilo.artifacts
  add column selection_revision bigint not null default 0
  check (selection_revision >= 0);

alter table quatilo.reactions
  add column selection_revision bigint not null default 0
  check (selection_revision >= 0),
  add column selection_hashes jsonb not null default '[]'::jsonb;

create table quatilo.artifact_files (
  id uuid primary key,
  artifact uuid not null references quatilo.artifacts (id),
  hash text not null references quatilo.contents (hash),
  name text not null check (name <> ''),
  media_type text not null,
  size bigint not null check (size >= 0 and size <= 10000000),
  considered boolean not null,
  unique (artifact, hash),
  unique (artifact, id)
);

create table quatilo.artifact_file_actions (
  seq bigint generated always as identity primary key,
  artifact uuid not null references quatilo.artifacts (id),
  file uuid not null,
  person text not null,
  action text not null check (action in ('attached', 'considered', 'disregarded')),
  created_at timestamptz not null,
  flow_run uuid,
  step_index integer,
  version integer,
  foreign key (artifact, file) references quatilo.artifact_files (artifact, id)
);

create index artifact_file_actions_artifact_idx
  on quatilo.artifact_file_actions (artifact, seq);

create table quatilo.artifact_file_operations (
  artifact uuid not null references quatilo.artifacts (id),
  person text not null,
  operation_id text not null check (operation_id <> ''),
  fingerprint text not null,
  result jsonb not null,
  primary key (artifact, person, operation_id)
);

grant select, insert, update on quatilo.artifact_files,
  quatilo.artifact_file_actions, quatilo.artifact_file_operations to quatilo_studio;
grant usage, select on sequence quatilo.artifact_file_actions_seq_seq to quatilo_studio;
