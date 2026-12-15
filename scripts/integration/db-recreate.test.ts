// Recreating the database (US4-1 to US4-3, SC-007) against the shared
// development database.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres, { type Sql } from "postgres";
import { databaseUrl, describeTarget } from "../database.ts";
import { recreateDatabase } from "./test-reset.ts";

let sql: Sql;
const scratch = mkdtempSync(join(tmpdir(), "db-recreate-"));

beforeAll(async () => {
  const url = databaseUrl();
  sql = postgres(url, { connect_timeout: 5, onnotice: () => {} });
  try {
    await sql`select 1`;
  } catch (error) {
    throw new Error(
      `Cannot reach the database at ${describeTarget(url)}: ${(error as Error).message}`,
    );
  }
  await recreateDatabase(sql);
});

afterAll(async () => {
  rmSync(scratch, { recursive: true, force: true });
  await sql?.end({ timeout: 5 });
});

/** The Quatilo schema's tables, columns, constraints, indexes and triggers. */
async function catalog() {
  return sql`
    select 'column' as kind, table_name || '.' || column_name || ' ' || data_type
      || ' ' || is_nullable || ' ' || coalesce(column_default, '') as name
    from information_schema.columns where table_schema = 'quatilo'
    union all
    select 'constraint', (select relname from pg_class where oid = conrelid) || ' ' || conname || ' '
      || pg_get_constraintdef(oid)
    from pg_constraint where connamespace = 'quatilo'::regnamespace
    union all
    select 'index', indexdef from pg_indexes where schemaname = 'quatilo'
    union all
    select 'trigger', (select relname from pg_class where oid = tgrelid) || ' ' || tgname from pg_trigger
    where not tgisinternal
      and tgrelid in (select oid from pg_class where relnamespace = 'quatilo'::regnamespace)
    order by 1, 2`;
}

async function counts() {
  const [row] = await sql<{ facts: number; positions: number }[]>`
    select (select count(*)::int from quatilo.facts) as facts,
      (select count(*)::int from quatilo.reader_positions) as positions`;
  return row;
}

test("recreating twice leaves the same schema and no rows (US4-1, US4-3)", async () => {
  await sql`insert into quatilo.facts (id, type, version, time, producer,
    actor_kind, actor_id, payload) values (gen_random_uuid(), 'version.approved',
    1, now(), 'studio', 'person', 'person-ana', '{}')`;
  await sql`insert into quatilo.reader_positions (reader, last_order) values ('a', 1)`;
  expect(await counts()).toEqual({ facts: 1, positions: 1 });

  await recreateDatabase(sql);
  const first = await catalog();
  expect(await counts()).toEqual({ facts: 0, positions: 0 });
  await recreateDatabase(sql);
  expect(await catalog()).toEqual(first);
  expect(await counts()).toEqual({ facts: 0, positions: 0 });

  const names = (kind: string) =>
    first.filter((row) => row.kind === kind).map((row) => row.name as string);
  expect(names("trigger")).toEqual([
    "facts facts_never_change",
    "facts facts_never_truncate",
    "facts facts_write_lock",
    "work_items work_items_notify",
  ]);
  expect(names("constraint").map((name) => name.split(" ")[1])).toEqual(
    expect.arrayContaining([
      "facts_id_key",
      "facts_pkey",
      "version_approved_by_person",
      "reader_positions_pkey",
    ]),
  );
  expect(names("index").join("\n")).toContain("facts_flow_run_idx");
});

test("a database without the Quatilo schema gets it (US4-2)", async () => {
  await sql`drop schema quatilo cascade`;
  await recreateDatabase(sql);
  const [row] =
    await sql`select to_regclass('quatilo.facts') is not null as exists`;
  expect(row?.exists).toBe(true);
});

test("a failing file rolls initialization back and is named", async () => {
  mkdirSync(join(scratch, "packages/a/sql"), { recursive: true });
  mkdirSync(join(scratch, "packages/b/sql"), { recursive: true });
  writeFileSync(
    join(scratch, "packages/a/sql/one.sql"),
    "create table quatilo.one (id int);\n",
  );
  writeFileSync(
    join(scratch, "packages/b/sql/two.sql"),
    "select missing from nowhere;\n",
  );
  let message = "";
  try {
    await recreateDatabase(sql, scratch, [
      "packages/a/sql/one.sql",
      "packages/b/sql/two.sql",
    ]);
  } catch (error) {
    message = (error as Error).message;
  }
  expect(message).toStartWith("packages/b/sql/two.sql: ");
  const [row] = await sql`
    select to_regclass('quatilo.one') is null as gone,
      to_regclass('quatilo.facts') is not null as kept`;
  expect(row).toEqual({ gone: true, kept: false });
  await recreateDatabase(sql);
});
