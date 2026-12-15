import { devDatabaseSuite } from "../src/testing/dev-database.contract.ts";
import { createFakeDevDatabase } from "../src/testing/dev-database.fake.ts";

devDatabaseSuite("fake", async (seed, situation) =>
  createFakeDevDatabase(seed, situation),
);
