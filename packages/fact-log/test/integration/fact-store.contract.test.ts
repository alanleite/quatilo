import { recreateDatabase } from "../../../../scripts/integration/test-reset.ts";
// The PostgreSQL adapter against a real database: the same contract suite as
// the fake, so the SQL, the write lock and the row lock are proven here.
import type { TransactionSql } from "postgres";
import { postgresFactStore } from "../../src/adapters/postgres-store.ts";
import { factStoreSuite } from "../../src/testing/fact-store.contract.ts";
import { connect, type Pool } from "./setup.ts";

let sql: Pool | undefined;
let admin: Pool | undefined;

factStoreSuite<TransactionSql>(
  "PostgreSQL",
  async () => {
    sql ??= await connect({ max: 4 });
    admin ??= await connect({ max: 1 });
    await recreateDatabase(admin);
    await admin`create table quatilo.test_records (
      seq bigserial primary key, value text not null)`;
    const pool = sql;
    const control = admin;
    return {
      store: postgresFactStore(pool),
      async record(tx, value) {
        await tx`insert into quatilo.test_records (value) values (${value})`;
      },
      async records() {
        const rows = await control<{ value: string }[]>`
          select value from quatilo.test_records order by seq`;
        return rows.map((row) => row.value);
      },
      async loseConnection(tx) {
        const [row] = await tx<
          { pid: number }[]
        >`select pg_backend_pid() as pid`;
        // Waits up to 5 s until the backend is gone.
        await control`select pg_terminate_backend(${row?.pid ?? 0}, 5000)`;
      },
      async dispose() {},
    };
  },
  async () => {
    await sql?.end({ timeout: 5 });
    await admin?.end({ timeout: 5 });
  },
);
