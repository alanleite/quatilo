-- The pull requests the Orchestrator follows until they merge or close
-- (specs/112-merged-outside): each one the Runner reported for a work item
-- of an execution run, with the run that last reported it and the order of
-- that report. Its fact reader `orchestrator-pull-requests` fills it from
-- the first fact of the log, so pull requests reported before this
-- migration are followed too; the facts stay the record.
create table quatilo.followed_pull_requests (
  artifact text not null,
  service text not null,
  number integer not null check (number > 0),
  url text not null,
  execution_run uuid not null references quatilo.execution_runs (id),
  since bigint not null check (since > 0),
  primary key (artifact, service, number)
);

grant select, insert, update, delete on quatilo.followed_pull_requests
  to quatilo_components;
