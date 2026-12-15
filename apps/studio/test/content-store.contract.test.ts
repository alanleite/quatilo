import { contentStoreContract } from "../src/testing/content-store.contract.ts";
import { createFakeContentStore } from "../src/testing/content-store.fake.ts";

contentStoreContract("fake", async () => {
  const fake = createFakeContentStore();
  return { store: fake.store, put: async (text) => fake.put(text) };
});
