// The PostgreSQL adapter against the development database, in its own schema:
// the same contract suite as the fake. A missing table is a table name that
// does not exist; the database itself is never changed for it.
import type { Sql } from "postgres";
import { databaseUrl } from "../../../../scripts/database.ts";
import {
  postgresDevDatabase,
  readOnlyConnection,
} from "../../src/adapters/postgres-dev-database.ts";
import { quatiloTables } from "../../src/domain/rows.ts";
import { devDatabaseSuite } from "../../src/testing/dev-database.contract.ts";
import { connectAdmin, dropSchema, seedSchema, testSchema } from "./setup.ts";

const unreachableUrl = "postgresql://quatilo:quatilo@127.0.0.1:1/quatilo";
let admin: Sql | undefined;
const pools: Sql[] = [];

devDatabaseSuite(
  "PostgreSQL",
  async (seed, situation) => {
    admin ??= await connectAdmin();
    await seedSchema(admin, seed);
    const sql = readOnlyConnection(
      situation.unreachable ? unreachableUrl : databaseUrl(),
    );
    pools.push(sql);
    const tables = Object.fromEntries(
      (situation.missing ?? []).map((key) => [
        key,
        `${quatiloTables[key]}_missing_on_purpose`,
      ]),
    );
    return postgresDevDatabase(sql, { schema: testSchema, tables });
  },
  async () => {
    await Promise.all(pools.map((sql) => sql.end({ timeout: 5 })));
    if (admin) await dropSchema(admin);
    await admin?.end({ timeout: 5 });
  },
);
