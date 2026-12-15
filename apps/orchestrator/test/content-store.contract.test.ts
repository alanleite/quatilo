import { contentStoreContract } from "../src/testing/content-store.contract.ts";
import { createFakeContentStore } from "../src/testing/content-store.fake.ts";

contentStoreContract("fake", async () => {
  const content = createFakeContentStore();
  return { content, put: content.put };
});
