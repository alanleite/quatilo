create table quatilo.managed_launches (
  id uuid primary key references quatilo.execution_runs (id),
  admission_order bigint not null unique,
  stage text not null,
  due_at timestamptz,
  document jsonb not null
);

create index managed_launches_current_idx on quatilo.managed_launches (admission_order)
  where stage <> 'protected' or due_at is not null;
grant select, insert, update on quatilo.managed_launches to quatilo_components;
