import { transactionalContentWriteSuite } from "../src/testing/transactional-content-write.contract.ts";
import { writeFakeContentInTransaction } from "../src/testing/transactional-content-write.fake.ts";

transactionalContentWriteSuite("fake", async () => {
  const contents = new Map<string, Uint8Array>();
  return {
    write: async (bytes, commit) => {
      const copy = new Map(contents);
      const hash = await writeFakeContentInTransaction(copy, bytes);
      if (commit) contents.set(hash, copy.get(hash) as Uint8Array);
      return hash;
    },
    read: async (hash) => {
      const bytes = contents.get(hash);
      return bytes ? { kind: "found", bytes } : { kind: "missing" };
    },
  };
});
