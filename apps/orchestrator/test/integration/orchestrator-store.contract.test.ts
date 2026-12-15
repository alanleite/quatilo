// The OrchestratorStore on PostgreSQL passes the same contract as the fake,
// as the components' database user.
import { createPostgresOrchestratorStore } from "../../src/adapters/postgres-orchestrator-store.ts";
import { orchestratorStoreContract } from "../../src/testing/orchestrator-store.contract.ts";
import { pool, recreate, urlAs } from "./setup.ts";

const components = pool(urlAs("components"));
const studio = pool(urlAs("studio"));

orchestratorStoreContract(
  "PostgreSQL",
  async () => {
    await recreate();
    return createPostgresOrchestratorStore(components);
  },
  async (id, archived) => {
    await studio`insert into quatilo.artifacts
      (id, created_by, created_at, archived_at, archived_by)
      values (${id}, 'ana', now(), ${archived ? new Date().toISOString() : null},
        ${archived ? "ana" : null})`;
  },
);
