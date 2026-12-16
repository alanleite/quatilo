-- Reopening a finished step (specs/110-reopen-step): a reopening starts a
-- new flow run from the step, with where it came from, and the run it
-- reopened becomes superseded. History is never edited.
alter table quatilo.flow_runs
  drop constraint flow_runs_state_check;

alter table quatilo.flow_runs
  add constraint flow_runs_state_check
    check (state in ('running', 'finished', 'superseded')),
  add column reopened_from uuid references quatilo.flow_runs (id),
  add column reopened_step integer check (reopened_step >= 0),
  add column reopen_reason text check (reopen_reason <> ''),
  add constraint flow_runs_reopened_check check (
    (reopened_from is null) = (reopened_step is null)
    and (reopened_from is null) = (reopen_reason is null)
  );
