import { afterAll } from "bun:test";
import postgres from "postgres";
import { databaseUrl } from "../../../../scripts/database.ts";
import { recreateDatabase } from "../../../../scripts/integration/test-reset.ts";
import {
  createPostgresContentStore,
  writeContentInTransaction,
} from "../../src/adapters/postgres-content-store.ts";
import { transactionalContentWriteSuite } from "../../src/testing/transactional-content-write.contract.ts";

const sql = postgres(databaseUrl(), { max: 2, onnotice: () => {} });
afterAll(async () => {
  await sql.end({ timeout: 5 });
});

transactionalContentWriteSuite("PostgreSQL", async () => {
  await recreateDatabase(sql);
  return {
    read: createPostgresContentStore(sql).read,
    write: async (bytes, commit) => {
      let hash = "";
      const rollback = new Error("rollback");
      try {
        await sql.begin(async (tx) => {
          hash = await writeContentInTransaction(tx, bytes);
          if (!commit) throw rollback;
        });
      } catch (error) {
        if (error !== rollback) throw error;
      }
      return hash;
    },
  };
});
