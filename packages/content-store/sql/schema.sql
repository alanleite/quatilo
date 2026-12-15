-- The content store's part of the Quatilo schema: content stored once by hash
-- (spec 005, FR-017; spec 007, research R8). Applied by `bun run db:prepare`
-- after the work queue's.

create table quatilo.contents (
  hash text primary key check (hash ~ '^sha256:[0-9a-f]{64}$'),
  bytes bytea not null,
  size bigint not null check (size >= 0),
  constraint contents_size check (size = octet_length(bytes))
);

-- The Runner stores what a session wrote; Studio only reads it.
grant select, insert on quatilo.contents to quatilo_components;
grant select on quatilo.contents to quatilo_studio;
