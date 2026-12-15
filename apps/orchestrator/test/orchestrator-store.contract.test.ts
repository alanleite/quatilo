import { createFakeDatabase } from "../src/testing/fake-database.ts";
import { orchestratorStoreContract } from "../src/testing/orchestrator-store.contract.ts";
import { createFakeOrchestratorStore } from "../src/testing/orchestrator-store.fake.ts";

let db = createFakeDatabase();
orchestratorStoreContract(
  "fake",
  async () => {
    db = createFakeDatabase();
    return createFakeOrchestratorStore(db);
  },
  async (id, archived) => {
    await db.transaction(async (tx) => {
      tx.state.knownArtifacts.add(id);
      if (archived) tx.state.archivedArtifacts.add(id);
      return { commit: true, result: null };
    });
  },
);
