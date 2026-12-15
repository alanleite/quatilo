// The fake content store passes the same contract suite as the folder store.
import { contentStoreSuite } from "../src/testing/content-store.contract.ts";
import { createFakeContentStore } from "../src/testing/content-store.fake.ts";

contentStoreSuite("fake", async () => {
  const fake = createFakeContentStore();
  return {
    store: fake.store,
    interrupted: fake.interrupted,
    plant: async (hash, bytes) => fake.plant(hash, bytes),
    names: async () => fake.names(),
  };
});
