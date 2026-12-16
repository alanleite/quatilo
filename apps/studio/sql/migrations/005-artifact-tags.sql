-- The artifact's tags (specs/109-artifact-tags): a sorted set of short
-- normalized texts that only the flows of its flow runs change. The list
-- filters by one tag with the GIN index.
alter table quatilo.artifacts
  add column tags text[] not null default '{}'
  check (
    array_position(tags, null) is null
    and array_to_string(tags, ' ') ~ '^([a-z0-9][a-z0-9:-]{0,31}( [a-z0-9][a-z0-9:-]{0,31})*)?$'
  );

create index artifacts_tags_idx on quatilo.artifacts using gin (tags);

-- The list filters by a flow that finished on the artifact.
create index flow_runs_finished_flow_idx on quatilo.flow_runs
  (artifact, (flow->>'id')) where state = 'finished';
