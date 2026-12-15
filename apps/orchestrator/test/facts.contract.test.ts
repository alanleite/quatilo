import { factsContract } from "../src/testing/facts.contract.ts";
import { createFakeFacts } from "../src/testing/facts.fake.ts";
import { createFakeDatabase } from "../src/testing/fake-database.ts";

factsContract("fake", async () => {
  const db = createFakeDatabase();
  const facts = createFakeFacts(db);
  return {
    facts,
    transaction: db.transaction,
    seed: (events) =>
      db.transaction(async (tx) => {
        facts.seed(tx, events);
        return { commit: true, result: undefined };
      }),
    seedRaw: (events) =>
      db.transaction(async (tx) => {
        facts.seedRaw(tx, events);
        return { commit: true, result: undefined };
      }),
  };
});
