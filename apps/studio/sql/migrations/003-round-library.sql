alter table quatilo.rounds
  add column generation_files jsonb,
  add column version_manifests jsonb;

alter table quatilo.versions add column generation_files jsonb;

alter table quatilo.artifact_file_actions
  alter column person drop not null,
  add column round uuid references quatilo.rounds (id),
  drop constraint artifact_file_actions_action_check,
  add constraint artifact_file_actions_action_check
    check (action in ('attached', 'considered', 'disregarded', 'added')),
  add constraint artifact_file_actions_origin_check
    check ((person is not null and round is null and action <> 'added') or
           (person is null and round is not null and action = 'added' and flow_run is not null
             and step_index is not null and version is not null));
