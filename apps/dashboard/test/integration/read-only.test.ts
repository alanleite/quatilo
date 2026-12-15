// The dashboard's connection cannot write, and a column that changed is shown
// as such instead of crashing.
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Sql } from "postgres";
import { databaseUrl } from "../../../../scripts/database.ts";
import {
  postgresDevDatabase,
  readOnlyConnection,
} from "../../src/adapters/postgres-dev-database.ts";
import { standardSeed } from "../../src/testing/seed.ts";
import { connectAdmin, dropSchema, seedSchema, testSchema } from "./setup.ts";

let admin: Sql;
let sql: Sql;

beforeAll(async () => {
  admin = await connectAdmin();
  await seedSchema(admin, standardSeed);
  sql = readOnlyConnection(databaseUrl());
});

afterAll(async () => {
  await sql.end({ timeout: 5 });
  await dropSchema(admin);
  await admin.end({ timeout: 5 });
});

test("the dashboard's connection refuses to write", async () => {
  const write = sql.unsafe(
    `insert into ${testSchema}.reader_positions (reader) values ('dashboard')`,
  );
  await expect(write).rejects.toMatchObject({ code: "25006" });
  const [row] = await admin.unsafe(
    `select count(*)::int as n from ${testSchema}.reader_positions where reader = 'dashboard'`,
  );
  expect(row?.n).toBe(0);
});

test("a changed column is a problem of its part, not a crash", async () => {
  await admin.unsafe(
    `alter table ${testSchema}.work_items rename column lease_ends_at to lease_until`,
  );
  const db = postgresDevDatabase(sql, { schema: testSchema });
  const queue = await db.queue();
  expect(queue.ok ? null : queue.problem.kind).toBe("changed-column");
  const facts = await db.facts({ type: null, producer: null, limit: 10 });
  expect(facts.ok).toBe(true);
});
