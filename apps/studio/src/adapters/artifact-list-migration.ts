export const artifactListMigration = {
  name: "002-studio-artifact-list",
  text: `
    alter table quatilo.artifacts
      add column updated_at timestamptz not null default clock_timestamp();
    create index artifacts_list_order on quatilo.artifacts
      (created_at desc, id asc);
    create index artifacts_updated_at on quatilo.artifacts (updated_at);
    create table quatilo.artifact_collection_revision (
      singleton boolean primary key default true check (singleton),
      revision bigint not null default 0
    );
    insert into quatilo.artifact_collection_revision (singleton) values (true);
    grant select, update on quatilo.artifact_collection_revision to quatilo_studio;
  `,
} as const;
