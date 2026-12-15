alter table quatilo.facts add constraint launch_decision_by_person
  check (type <> 'launch.decision-requested' or
    (actor_kind = 'person' and producer = 'studio'));

alter policy facts_by_components on quatilo.facts
  with check (type not in ('version.approved', 'launch.decision-requested'));
