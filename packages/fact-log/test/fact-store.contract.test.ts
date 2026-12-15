// The in-memory fake passes the same contract suite as the PostgreSQL adapter.
import { factStoreSuite } from "../src/testing/fact-store.contract.ts";
import {
  createFakeFactStore,
  type FakeTx,
} from "../src/testing/fact-store.fake.ts";

factStoreSuite<FakeTx>("in-memory fake", async () => {
  const fake = createFakeFactStore();
  return {
    store: fake.store,
    record: async (tx, value) => fake.record(tx, value),
    records: async () => fake.records() as string[],
    loseConnection: async (tx) => fake.loseConnection(tx),
    dispose: async () => {},
  };
});
