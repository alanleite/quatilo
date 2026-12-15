import { createFakeContentStore } from "../src/testing/content-store.fake.ts";
import { createFakeArtifactEvents } from "../src/testing/artifact-events.fake.ts";
import { createFakeDatabase } from "../src/testing/fake-database.ts";
import { studioStoreContract } from "../src/testing/studio-store.contract.ts";
import { createFakeStudioStore } from "../src/testing/studio-store.fake.ts";

studioStoreContract("fake", async () => {
  const content = createFakeContentStore();
  const db = createFakeDatabase();
  return {
    store: createFakeStudioStore(db),
    events: createFakeArtifactEvents(db),
    hasContent: async (hash) => db.committed().contents.has(hash),
    hashOf: async (text) => content.put(text),
    seedPending: async (artifact, type, reader) => {
      await db.transaction(async (tx) => {
        tx.state.work.push({
          event: { id: "pending", artifact },
          attemptLimit: 1,
        });
        tx.state.finishedWork.add("pending");
        tx.state.facts.push({ type, artifact, causedBy: "pending" });
        return { commit: true, result: null };
      });
      return async () => {
        await db.transaction(async (tx) => {
          tx.state.readerPositions.set(reader, tx.state.facts.length);
          return { commit: true, result: null };
        });
      };
    },
    seedWork: async (artifact) => {
      await db.transaction(async (tx) => {
        tx.state.work.push({
          event: { id: "queued", artifact },
          attemptLimit: 1,
        });
        return { commit: true, result: null };
      });
    },
  };
});
