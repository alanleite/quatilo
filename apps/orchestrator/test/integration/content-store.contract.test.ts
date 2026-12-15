// The Orchestrator's read-only ContentStore on PostgreSQL, with the content
// written as the Runner's database user would.
import { createPostgresContentStore } from "@quatilo/content-store";
import { createPostgresContent } from "../../src/adapters/postgres-content.ts";
import { contentStoreContract } from "../../src/testing/content-store.contract.ts";
import { pool, recreate, urlAs } from "./setup.ts";

const components = pool(urlAs("components"));

contentStoreContract("PostgreSQL", async () => {
  await recreate();
  const writer = createPostgresContentStore(components);
  return {
    content: createPostgresContent(components),
    put: async (bytes) => {
      const written = await writer.write(bytes);
      if (written.kind !== "written") throw new Error(written.reason);
      return written.hash;
    },
  };
});
