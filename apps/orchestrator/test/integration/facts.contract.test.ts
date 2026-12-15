// Facts on the PostgreSQL fact log passes the same contract as the fake, as
// the components' database user, with Studio's facts written by Studio's.
import {
  isFactWriteRefused,
  postgresFactStore,
  writeFacts,
  type WrittenFact,
} from "@quatilo/fact-log";
import { createLogFacts } from "../../src/adapters/log-facts.ts";
import { createPostgresOrchestratorStore } from "../../src/adapters/postgres-orchestrator-store.ts";
import { factsContract } from "../../src/testing/facts.contract.ts";
import { pool, recreate, urlAs } from "./setup.ts";

const components = pool(urlAs("components"));
const studio = pool(urlAs("studio"));

factsContract("PostgreSQL", async () => {
  await recreate();
  return {
    facts: createLogFacts(components),
    transaction: createPostgresOrchestratorStore(components).transaction,
    seed: async (events) => {
      await studio.begin(async (tx) => {
        const written = await writeFacts(postgresFactStore(studio), tx, events);
        if (isFactWriteRefused(written))
          throw new Error(JSON.stringify(written.refusal));
      });
    },
    seedRaw: async (events) => {
      await studio.begin(async (tx) => {
        await postgresFactStore(studio).append(
          tx,
          events as unknown as WrittenFact[],
        );
      });
    },
  };
});
