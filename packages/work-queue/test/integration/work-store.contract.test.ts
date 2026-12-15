// The PostgreSQL adapter against a real database, through the same contract
// suite as the fake: the SQL, the row locks and the notification.
import { afterAll } from "bun:test";
import type { Sql, TransactionSql } from "postgres";
import { postgresWorkStore } from "../../src/adapters/postgres-work-store.ts";
import { workStoreSuite } from "../../src/testing/work-store.contract.ts";
import { connect, recreate } from "./setup.ts";

let sql: Sql | undefined;
let admin: Sql | undefined;

workStoreSuite<TransactionSql>("PostgreSQL", async () => {
  sql ??= await connect({ max: 6 });
  admin ??= await connect({ max: 1 });
  await recreate(admin);
  return { store: postgresWorkStore(sql), dispose: async () => {} };
});

afterAll(async () => {
  await sql?.end({ timeout: 5 });
  await admin?.end({ timeout: 5 });
});
