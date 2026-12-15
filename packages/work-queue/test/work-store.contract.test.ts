import { workStoreSuite } from "../src/testing/work-store.contract.ts";
import { createFakeWorkStore } from "../src/testing/work-store.fake.ts";

workStoreSuite("fake", async () => ({
  store: createFakeWorkStore().store,
  dispose: async () => {},
}));
