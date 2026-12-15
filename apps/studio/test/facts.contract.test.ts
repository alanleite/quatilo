import { factsContract } from "../src/testing/facts.contract.ts";
import { createFakeFacts } from "../src/testing/facts.fake.ts";
import { createFakeDatabase } from "../src/testing/fake-database.ts";

factsContract("fake", async () => {
  const db = createFakeDatabase();
  return { facts: createFakeFacts(db), transaction: db.transaction };
});
