create table quatilo.launch_facts (
  sequence bigint generated always as identity primary key,
  launch uuid not null,
  fact uuid not null unique,
  event jsonb not null
);
create index launch_facts_launch_idx on quatilo.launch_facts (launch, sequence);
grant select, insert on quatilo.launch_facts to quatilo_components;
grant usage, select on sequence quatilo.launch_facts_sequence_seq to quatilo_components;
