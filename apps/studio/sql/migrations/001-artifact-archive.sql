alter table quatilo.artifacts drop constraint artifacts_check1;

create function quatilo.lock_artifact_archive(p_id uuid)
returns table (archived_at timestamptz)
language sql security definer set search_path = pg_catalog
as $$
  select a.archived_at from quatilo.artifacts a
  where a.id = p_id for share
$$;

revoke all on function quatilo.lock_artifact_archive(uuid) from public;
grant execute on function quatilo.lock_artifact_archive(uuid)
  to quatilo_components;
