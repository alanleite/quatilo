grant usage on schema quatilo to quatilo_dashboard;
grant select on all tables in schema quatilo to quatilo_dashboard;
alter default privileges in schema quatilo grant select on tables to quatilo_dashboard;
create policy facts_by_dashboard on quatilo.facts for select
  to quatilo_dashboard using (true);
