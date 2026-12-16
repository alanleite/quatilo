import { afterAll, beforeAll, expect, test } from "bun:test";
import postgres, { type Sql } from "postgres";
import { databaseUrl } from "../database.ts";
import { migrations, prepareDatabase } from "../db-prepare.ts";
import { clearDatabase, recreateDatabase } from "./test-reset.ts";

let sql: Sql;
beforeAll(async () => {
  sql = postgres(databaseUrl(), { max: 1, onnotice: () => {} });
  await recreateDatabase(sql, undefined, undefined, { baselineOnly: true });
});
afterAll(async () => {
  await sql.end({ timeout: 5 });
});

test("round library upgrade preserves in-flight rounds and existing library history", async () => {
  await recreateDatabase(sql, undefined, undefined, { baselineOnly: true });
  await prepareDatabase(sql, undefined, undefined, {
    coordinated: true,
    migrations: migrations.slice(0, -1),
  });
  const artifact = crypto.randomUUID();
  const flowRun = crypto.randomUUID();
  const round = crypto.randomUUID();
  const file = crypto.randomUUID();
  const hash = `sha256:${"a".repeat(64)}`;
  await sql`insert into quatilo.artifacts (id, created_by, created_at) values (${artifact}, 'ana', now())`;
  await sql`insert into quatilo.flow_runs (id, artifact, ordinal, flow, state, current_step, started_by, started_at)
    values (${flowRun}, ${artifact}, 1, '{}'::jsonb, 'running', 0, 'ana', now())`;
  await sql`insert into quatilo.rounds (id, flow_run, step_index, kind, state, attempts_used, created_at)
    values (${round}, ${flowRun}, 0, 'start', 'writing', 0, now())`;
  await sql`insert into quatilo.versions (flow_run, step_index, number, recorded_at) values (${flowRun}, 0, 1, now())`;
  await sql`insert into quatilo.reactions (id, flow_run, step_index, number, person, kind, roles, counts, snapshot, created_at)
    values (${crypto.randomUUID()}, ${flowRun}, 0, 1, 'ana', 'approve', array['product'], true, '{}'::jsonb, now())`;
  await sql`insert into quatilo.contents (hash, bytes, size) values (${hash}, ${Buffer.from("old")}, 3)`;
  await sql`insert into quatilo.artifact_files (id, artifact, hash, name, media_type, size, considered)
    values (${file}, ${artifact}, ${hash}, 'old.txt', 'text/plain', 3, true)`;
  await sql`insert into quatilo.artifact_file_actions (artifact, file, person, action, created_at)
    values (${artifact}, ${file}, 'ana', 'attached', now())`;
  expect(
    await prepareDatabase(sql, undefined, undefined, { coordinated: true }),
  ).toBe("migrated");
  expect([
    ...(await sql`select generation_files, version_manifests from quatilo.rounds where id = ${round}`),
  ]).toEqual([{ generation_files: null, version_manifests: null }]);
  expect([
    ...(await sql`select generation_files from quatilo.versions where flow_run = ${flowRun}`),
  ]).toEqual([{ generation_files: null }]);
  expect([
    ...(await sql`select person, action, round from quatilo.artifact_file_actions where artifact = ${artifact}`),
  ]).toEqual([{ person: "ana", action: "attached", round: null }]);
  expect([
    ...(await sql`select counts from quatilo.reactions where flow_run = ${flowRun}`),
  ]).toEqual([{ counts: true }]);
  expect([
    ...(await sql`select considered from quatilo.artifact_files where id = ${file}`),
  ]).toEqual([{ considered: true }]);
});

test("the artifact library migration preserves existing data and grants Studio content writes", async () => {
  await recreateDatabase(sql, undefined, undefined, { baselineOnly: true });
  const artifact = "e36d7221-09eb-4940-a809-a0434765ae6c";
  const flowRun = "951c8df3-99d6-4cd3-a320-e5c15c0309f4";
  await sql`insert into quatilo.artifacts (id, created_by, created_at)
    values (${artifact}, 'ana', '2026-01-01T00:00:00Z')`;
  await sql`insert into quatilo.flow_runs
    (id, artifact, ordinal, flow, state, current_step, started_by, started_at)
    values (${flowRun}, ${artifact}, 1, '{}'::jsonb, 'running', 0, 'ana', now())`;
  await sql`insert into quatilo.versions (flow_run, step_index, number, recorded_at)
    values (${flowRun}, 0, 1, now())`;
  await sql`insert into quatilo.reactions
    (id, flow_run, step_index, number, person, kind, roles, counts, snapshot, created_at)
    values ('15d07d74-167b-4c89-b0e5-815269762c53', ${flowRun}, 0, 1, 'ana', 'approve',
      array['product'], true, '{"value":"preserved"}'::jsonb, now())`;
  const hash = `sha256:${"a".repeat(64)}`;
  await sql`insert into quatilo.contents (hash, bytes, size)
    values (${hash}, ${Buffer.from("old")}, 3)`;
  const before = await sql`select hash, encode(bytes, 'hex') as bytes, size
    from quatilo.contents where hash = ${hash}`;
  expect(
    await prepareDatabase(sql, undefined, undefined, { coordinated: true }),
  ).toBe("migrated");
  expect(
    await sql`select hash, encode(bytes, 'hex') as bytes, size
      from quatilo.contents where hash = ${hash}`,
  ).toEqual(before);
  const [library] = await sql<{ files: boolean }[]>`
    select to_regclass('quatilo.artifact_files') is not null as files`;
  expect(library?.files).toBe(true);
  const [reaction] = await sql<
    {
      selection_revision: string;
      selection_hashes: string[];
      snapshot: unknown;
    }[]
  >`
    select selection_revision::text, selection_hashes, snapshot
    from quatilo.reactions where flow_run = ${flowRun}`;
  expect(reaction).toEqual({
    selection_revision: "0",
    selection_hashes: [],
    snapshot: { value: "preserved" },
  });
  await sql.begin(async (tx) => {
    await tx`insert into quatilo.artifact_files
      (id, artifact, hash, name, media_type, size, considered)
      values ('589d7b1a-8f06-4a77-89d5-680319a094c8', ${artifact}, ${hash},
        'old.txt', 'text/plain', 3, true)`;
    await tx`update quatilo.artifacts set selection_revision = 1 where id = ${artifact}`;
  });
  const [afterAttachment] = await sql<{ counts: boolean; snapshot: unknown }[]>`
    select r.selection_revision = a.selection_revision as counts, r.snapshot
    from quatilo.reactions r
    join quatilo.flow_runs f on f.id = r.flow_run
    join quatilo.artifacts a on a.id = f.artifact
    where r.flow_run = ${flowRun}`;
  expect(afterAttachment).toEqual({
    counts: false,
    snapshot: { value: "preserved" },
  });
  const [grant] = await sql<{ allowed: boolean }[]>`
    select has_table_privilege('quatilo_studio', 'quatilo.contents', 'INSERT') as allowed`;
  expect(grant?.allowed).toBe(true);
});

test("the archive migration preserves V0 data and permits an archived waiting flow", async () => {
  await recreateDatabase(sql, undefined, undefined, { baselineOnly: true });
  const artifact = "d7598208-0956-46a0-bbac-4ba1fc4c9773";
  const run = "bb2288d6-e853-4b19-ae3f-20278c4423ea";
  await sql`insert into quatilo.artifacts
    (id, created_by, created_at, current_flow_run)
    values (${artifact}, 'ana', '2026-01-01T00:00:00Z', ${run})`;
  const before = await sql`
    select md5(to_jsonb(a)::text) as hash
    from quatilo.artifacts a where id = ${artifact}`;
  expect(
    await prepareDatabase(sql, undefined, undefined, { coordinated: true }),
  ).toBe("migrated");
  const after = await sql`
    select md5((to_jsonb(a) - 'updated_at' - 'selection_revision' - 'tags')::text) as hash
    from quatilo.artifacts a where id = ${artifact}`;
  expect(after).toEqual(before);
  expect([
    ...(await sql`select tags from quatilo.artifacts where id = ${artifact}`),
  ]).toEqual([{ tags: [] }]);
  const locked = await sql.begin(async (tx) => {
    await tx`set local role quatilo_components`;
    return tx`select archived_at from quatilo.lock_artifact_archive(${artifact}::uuid)`;
  });
  expect(locked[0]?.archived_at).toBeNull();
  await expect(
    sql.begin(async (tx) => {
      await tx`set local role quatilo_components`;
      await tx`update quatilo.artifacts set archived_by = 'other' where id = ${artifact}`;
    }),
  ).rejects.toThrow();
  await sql`update quatilo.artifacts set archived_at = now(), archived_by = 'ana'
    where id = ${artifact}`;
  await expect(
    sql`update quatilo.artifacts set archived_by = null where id = ${artifact}`,
  ).rejects.toThrow();
  await recreateDatabase(sql, undefined, undefined, { baselineOnly: true });
});

test("V0 is recorded and a repeated preparation preserves data by hash", async () => {
  await recreateDatabase(sql, undefined, undefined, { baselineOnly: true });
  await sql`insert into quatilo.reader_positions (reader, last_order) values ('preserved', 42)`;
  const before =
    await sql`select md5(string_agg(reader || last_order::text, ',' order by reader)) as hash from quatilo.reader_positions`;
  expect(
    await prepareDatabase(sql, undefined, undefined, { migrations: [] }),
  ).toBe("current");
  const after =
    await sql`select md5(string_agg(reader || last_order::text, ',' order by reader)) as hash from quatilo.reader_positions`;
  expect(after).toEqual(before);
  expect([
    ...(await sql`select position, name from quatilo.schema_history`),
  ]).toEqual([{ position: 0, name: "V0" }]);
});

test("Studio list migration preserves existing artifacts and initializes their update time", async () => {
  await recreateDatabase(sql, undefined, undefined, { baselineOnly: true });
  await sql`insert into quatilo.artifacts (id, created_by, created_at)
    values ('00000000-0000-4000-8000-000000000001', 'ana', '2026-01-01T00:00:00Z')`;
  expect(
    await prepareDatabase(sql, undefined, undefined, {
      migrations,
      coordinated: true,
    }),
  ).toBe("migrated");
  const rows = await sql`select created_by, updated_at is not null as updated
    from quatilo.artifacts`;
  expect([...rows]).toEqual([{ created_by: "ana", updated: true }]);
});

test("unregistered schema refuses without changing data or roles", async () => {
  await recreateDatabase(sql, undefined, undefined, { baselineOnly: true });
  await sql`insert into quatilo.reader_positions (reader, last_order) values ('unknown-proof', 91)`;
  const dataBefore =
    await sql`select md5(string_agg(reader || ':' || last_order::text, ',' order by reader)) as hash from quatilo.reader_positions`;
  await sql`alter table quatilo.schema_history rename to old_history`;
  const before =
    await sql`select rolname, rolpassword from pg_authid where rolname like 'quatilo_%' order by rolname`;
  await expect(
    prepareDatabase(sql, undefined, undefined, { migrations: [] }),
  ).rejects.toThrow("new PostgreSQL cluster");
  const after =
    await sql`select rolname, rolpassword from pg_authid where rolname like 'quatilo_%' order by rolname`;
  expect(after).toEqual(before);
  expect(
    await sql`select md5(string_agg(reader || ':' || last_order::text, ',' order by reader)) as hash from quatilo.reader_positions`,
  ).toEqual(dataBefore);
  expect([...(await sql`select name from quatilo.old_history`)]).toEqual([
    { name: "V0" },
  ]);
});

test("pending migrations refuse without coordination and apply in order when coordinated", async () => {
  await recreateDatabase(sql, undefined, undefined, { baselineOnly: true });
  const migrations = [
    {
      name: "001",
      text: "create table quatilo.migration_test (value integer)",
    },
    { name: "002", text: "insert into quatilo.migration_test values (7)" },
  ];
  await sql`insert into quatilo.reader_positions (reader, last_order) values ('migration-refusal', 44)`;
  const dataBefore =
    await sql`select md5(string_agg(reader || ':' || last_order::text, ',' order by reader)) as hash from quatilo.reader_positions`;
  const rolesBefore =
    await sql`select rolname, rolpassword from pg_authid where rolname like 'quatilo_%' order by rolname`;
  const historyBefore =
    await sql`select position, name, checksum from quatilo.schema_history order by position`;
  await expect(
    prepareDatabase(sql, undefined, undefined, { migrations }),
  ).rejects.toThrow("coordination");
  expect([...(await sql`select name from quatilo.schema_history`)]).toEqual([
    { name: "V0" },
  ]);
  expect(
    await sql`select md5(string_agg(reader || ':' || last_order::text, ',' order by reader)) as hash from quatilo.reader_positions`,
  ).toEqual(dataBefore);
  expect(
    await sql`select rolname, rolpassword from pg_authid where rolname like 'quatilo_%' order by rolname`,
  ).toEqual(rolesBefore);
  expect(
    await sql`select position, name, checksum from quatilo.schema_history order by position`,
  ).toEqual(historyBefore);
  expect(
    await prepareDatabase(sql, undefined, undefined, {
      migrations,
      coordinated: true,
    }),
  ).toBe("migrated");
  expect([...(await sql`select value from quatilo.migration_test`)]).toEqual([
    { value: 7 },
  ]);
  expect(await prepareDatabase(sql, undefined, undefined, { migrations })).toBe(
    "current",
  );
});

test("failed migration rolls back both SQL and history", async () => {
  await recreateDatabase(sql, undefined, undefined, { baselineOnly: true });
  const migrations = [
    { name: "001", text: "create table quatilo.partial (value integer)" },
    { name: "002", text: "select * from quatilo.missing" },
  ];
  await expect(
    prepareDatabase(sql, undefined, undefined, {
      migrations,
      coordinated: true,
    }),
  ).rejects.toThrow();
  expect([
    ...(await sql`select to_regclass('quatilo.partial') as object`),
  ]).toEqual([{ object: null }]);
  expect([...(await sql`select name from quatilo.schema_history`)]).toEqual([
    { name: "V0" },
  ]);
});

test("an empty cluster is initialized once when two preparations race", async () => {
  await clearDatabase(sql);
  await sql.unsafe(
    "drop role quatilo_dashboard, quatilo_studio, quatilo_components, quatilo_owner",
  );
  const other = postgres(databaseUrl(), { max: 1, onnotice: () => {} });
  try {
    const results = await Promise.all([
      prepareDatabase(sql, undefined, undefined, { migrations: [] }),
      prepareDatabase(other, undefined, undefined, { migrations: [] }),
    ]);
    expect(results.sort()).toEqual(["current", "initialized"]);
    expect([
      ...(await sql`select position, name from quatilo.schema_history`),
    ]).toEqual([{ position: 0, name: "V0" }]);
    expect([
      ...(await sql`select rolname from pg_roles where rolname in ('quatilo_owner', 'quatilo_studio', 'quatilo_components', 'quatilo_dashboard') order by rolname`),
    ]).toEqual([
      { rolname: "quatilo_components" },
      { rolname: "quatilo_dashboard" },
      { rolname: "quatilo_owner" },
      { rolname: "quatilo_studio" },
    ]);
  } finally {
    await other.end({ timeout: 5 });
  }
});

test("an empty cluster refuses pending migrations unless coordinated", async () => {
  await clearDatabase(sql);
  await sql.unsafe(
    "drop role quatilo_dashboard, quatilo_studio, quatilo_components, quatilo_owner",
  );
  const migrations = [
    { name: "001", text: "create table quatilo.new_table (value integer)" },
  ];
  await expect(
    prepareDatabase(sql, undefined, undefined, { migrations }),
  ).rejects.toThrow("coordination");
  expect([...(await sql`select to_regnamespace('quatilo') as schema`)]).toEqual(
    [{ schema: null }],
  );
  expect(
    await prepareDatabase(sql, undefined, undefined, {
      migrations,
      coordinated: true,
    }),
  ).toBe("initialized");
  expect([
    ...(await sql`select name from quatilo.schema_history order by position`),
  ]).toEqual([{ name: "V0" }, { name: "001" }]);
});

test("test cleanup refuses a connection different from its authorized URL", async () => {
  const other = postgres("postgresql://wrong:wrong@127.0.0.1:1/other");
  try {
    await expect(clearDatabase(other)).rejects.toThrow("different database");
  } finally {
    await other.end({ timeout: 0 });
  }
});

test("existing roles without a schema are refused without changing roles", async () => {
  await clearDatabase(sql);
  const before =
    await sql`select rolname, rolpassword from pg_authid where rolname like 'quatilo_%' order by rolname`;
  await expect(
    prepareDatabase(sql, undefined, undefined, { migrations: [] }),
  ).rejects.toThrow("new PostgreSQL cluster");
  const after =
    await sql`select rolname, rolpassword from pg_authid where rolname like 'quatilo_%' order by rolname`;
  expect(after).toEqual(before);
  expect([...(await sql`select to_regnamespace('quatilo') as schema`)]).toEqual(
    [{ schema: null }],
  );
  await recreateDatabase(sql, undefined, undefined, { baselineOnly: true });
});

test("test cleanup refuses a server whose data directory does not match", async () => {
  const key = "QUATILO_TEST_DATABASE_DIRECTORIES";
  const previous = process.env[key];
  process.env[key] = JSON.stringify({
    [sql.options.port[0]]: "/tmp/quatilo-test-db-not-this-server/data",
  });
  try {
    await expect(clearDatabase(sql)).rejects.toThrow(
      "unowned PostgreSQL cluster",
    );
    const [row] =
      await sql`select to_regnamespace('quatilo') is not null as present`;
    expect(row?.present).toBe(true);
  } finally {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
});

test("the dashboard's user reads every table of the schema, writes none and opens read-only sessions", async () => {
  await recreateDatabase(sql);
  const privileges = await sql<
    { name: string; reads: boolean; writes: boolean }[]
  >`
    select c.relname as name,
           has_table_privilege('quatilo_dashboard', c.oid, 'SELECT') as reads,
           has_table_privilege('quatilo_dashboard', c.oid,
             'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') as writes
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'quatilo' and c.relkind in ('r', 'p', 'v', 'm')
    order by c.relname`;
  expect(privileges.map((row) => row.name)).toContain("schema_history");
  expect(privileges.map((row) => row.name)).toContain("artifact_files");
  expect(privileges.filter((row) => !row.reads || row.writes)).toEqual([]);
  const [settings] = await sql<{ setconfig: string[] }[]>`
    select s.setconfig from pg_db_role_setting s
    join pg_roles r on r.oid = s.setrole
    where r.rolname = 'quatilo_dashboard' and s.setdatabase = 0`;
  expect(settings?.setconfig).toContain("default_transaction_read_only=on");
  await sql`insert into quatilo.facts
    (id, type, version, time, producer, actor_kind, actor_id, payload)
    values (${crypto.randomUUID()}, 'run.validated', 1, now(), 'runner',
      'component', 'runner', '{}'::jsonb)`;
  const asDashboard = <T>(
    query: (tx: postgres.TransactionSql) => Promise<T>,
  ): Promise<T> =>
    sql.begin(async (tx) => {
      await tx`set local role quatilo_dashboard`;
      return query(tx);
    }) as Promise<T>;
  expect([
    ...(await asDashboard(
      (tx) => tx`select count(*)::int as n from quatilo.facts`,
    )),
  ]).toEqual([{ n: 1 }]);
  expect(
    (
      await asDashboard(
        (tx) => tx`select count(*)::int as n from quatilo.schema_history`,
      )
    )[0]?.n,
  ).toBeGreaterThan(1);
  for (const write of [
    "insert into quatilo.facts (id, type, version, time, producer, actor_kind, actor_id, payload) values (gen_random_uuid(), 'x', 1, now(), 'dashboard', 'component', 'dashboard', '{}')",
    "update quatilo.artifacts set title = 'x'",
    "delete from quatilo.schema_history",
    "truncate quatilo.contents",
    "create table quatilo.dashboard_owned (value integer)",
  ])
    await expect(asDashboard((tx) => tx.unsafe(write))).rejects.toThrow(
      /permission denied|must be owner/,
    );
  const later = [
    ...migrations,
    {
      name: "999-later-table",
      text: "create table quatilo.later_table (value integer)",
    },
  ];
  await prepareDatabase(sql, undefined, undefined, {
    coordinated: true,
    migrations: later,
  });
  expect([
    ...(await sql`select has_table_privilege('quatilo_dashboard', 'quatilo.later_table', 'SELECT') as reads,
      has_table_privilege('quatilo_dashboard', 'quatilo.later_table', 'INSERT') as writes`),
  ]).toEqual([{ reads: true, writes: false }]);
  await recreateDatabase(sql, undefined, undefined, { baselineOnly: true });
});

test("the dashboard's user logs in only when preparation is given its password, and its sessions are read only", async () => {
  await clearDatabase(sql);
  await sql.unsafe(
    "drop role quatilo_dashboard, quatilo_studio, quatilo_components, quatilo_owner",
  );
  await prepareDatabase(sql, undefined, undefined, {
    coordinated: true,
    passwords: { studio: "quatilo_studio", components: "quatilo_components" },
  });
  expect([
    ...(await sql`select rolcanlogin from pg_roles where rolname = 'quatilo_dashboard'`),
  ]).toEqual([{ rolcanlogin: false }]);
  const password = "d".repeat(32);
  expect(
    await prepareDatabase(sql, undefined, undefined, {
      coordinated: true,
      passwords: {
        studio: "quatilo_studio",
        components: "quatilo_components",
        dashboard: password,
      },
    }),
  ).toBe("current");
  const url = new URL(databaseUrl());
  url.username = "quatilo_dashboard";
  url.password = password;
  const dashboard = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    expect([
      ...(await dashboard`select current_setting('transaction_read_only') as read_only,
        (select count(*)::int from quatilo.artifacts) as artifacts`),
    ]).toEqual([{ read_only: "on", artifacts: 0 }]);
    await expect(
      dashboard`insert into quatilo.artifacts (id, created_by, created_at) values (gen_random_uuid(), 'x', now())`,
    ).rejects.toThrow(/read-only|permission denied/);
  } finally {
    await dashboard.end({ timeout: 5 });
  }
  await recreateDatabase(sql, undefined, undefined, { baselineOnly: true });
});

test("upgrading a database an earlier version prepared creates the dashboard's user unable to log in and grants it reads only", async () => {
  await clearDatabase(sql);
  await sql.unsafe(
    "drop role quatilo_dashboard, quatilo_studio, quatilo_components, quatilo_owner",
  );
  const earlier = migrations.slice(
    0,
    migrations.findIndex(
      (migration) => migration.name === "dashboard-001-reader",
    ),
  );
  expect(earlier.length).toBeGreaterThan(0);
  await prepareDatabase(sql, undefined, undefined, {
    coordinated: true,
    migrations: earlier,
  });
  await sql.unsafe("drop role quatilo_dashboard");
  expect(
    await prepareDatabase(sql, undefined, undefined, {
      coordinated: true,
      passwords: { studio: "quatilo_studio", components: "quatilo_components" },
    }),
  ).toBe("migrated");
  expect([
    ...(await sql`select r.rolcanlogin, s.setconfig
      from pg_roles r left join pg_db_role_setting s on s.setrole = r.oid
      where r.rolname = 'quatilo_dashboard'`),
  ]).toEqual([
    { rolcanlogin: false, setconfig: ["default_transaction_read_only=on"] },
  ]);
  expect([
    ...(await sql`select bool_and(has_table_privilege('quatilo_dashboard', c.oid, 'SELECT')) as reads,
      bool_or(has_table_privilege('quatilo_dashboard', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE')) as writes
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'quatilo' and c.relkind in ('r', 'p')`),
  ]).toEqual([{ reads: true, writes: false }]);
  expect(
    (
      await sql`select name from quatilo.schema_history order by position desc limit 1`
    )[0]?.name,
  ).toBe(migrations.at(-1)?.name);
  expect([
    ...(await sql`select name from quatilo.schema_history where name = 'dashboard-001-reader'`),
  ]).toHaveLength(1);
  await recreateDatabase(sql, undefined, undefined, { baselineOnly: true });
});
