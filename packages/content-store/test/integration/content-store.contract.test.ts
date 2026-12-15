import { recreateDatabase } from "../../../../scripts/integration/test-reset.ts";
// The PostgreSQL content store passes the same contract suite as the fake,
// on the test run's own database.
import { afterAll } from "bun:test";
import postgres from "postgres";
import { databaseUrl } from "../../../../scripts/database.ts";
import { createPostgresContentStore } from "../../src/adapters/postgres-content-store.ts";
import { contentStoreSuite } from "../../src/testing/content-store.contract.ts";

const sql = postgres(databaseUrl(), { max: 2, onnotice: () => {} });
afterAll(async () => {
  await sql.end({ timeout: 5 });
});

contentStoreSuite("PostgreSQL", async () => {
  await recreateDatabase(sql);
  return {
    store: createPostgresContentStore(sql),
    interrupted: createPostgresContentStore(sql, {
      beforeCommit: () => {
        throw new Error("interrupted before the commit");
      },
    }),
    plant: async (hash, bytes) => {
      await sql`insert into quatilo.contents (hash, bytes, size)
        values (${hash}, ${Buffer.from(bytes)}, ${bytes.byteLength})`;
    },
    hashes: async () =>
      (
        await sql<{ hash: string }[]>`
          select hash from quatilo.contents order by hash`
      ).map((row) => row.hash),
  };
});
