// Facts on the PostgreSQL fact log passes the same contract as the fake, as
// Studio's database user.
import { createLogFacts } from "../../src/adapters/log-facts.ts";
import { createPostgresStudioStore } from "../../src/adapters/postgres-studio-store.ts";
import { factsContract } from "../../src/testing/facts.contract.ts";
import { pool, recreate, urlAs } from "./setup.ts";

const studio = pool(urlAs("studio"));

factsContract("PostgreSQL", async () => {
  await recreate();
  return {
    facts: createLogFacts(studio),
    transaction: createPostgresStudioStore(studio).transaction,
  };
});
