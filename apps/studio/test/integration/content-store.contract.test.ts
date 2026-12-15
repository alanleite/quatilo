// Studio's read-only ContentStore on PostgreSQL, as Studio's database user,
// with the content written as the Runner's user would.
import { createPostgresContentStore } from "@quatilo/content-store";
import { createPostgresContent } from "../../src/adapters/postgres-content.ts";
import { contentStoreContract } from "../../src/testing/content-store.contract.ts";
import { pool, recreate, urlAs } from "./setup.ts";

const studio = pool(urlAs("studio"));
const runner = pool(urlAs("components"));

contentStoreContract("PostgreSQL", async () => {
  await recreate();
  const writer = createPostgresContentStore(runner);
  return {
    store: createPostgresContent(studio),
    put: async (text) => {
      const written = await writer.write(new TextEncoder().encode(text));
      if (written.kind !== "written") throw new Error(written.reason);
      return written.hash;
    },
  };
});
