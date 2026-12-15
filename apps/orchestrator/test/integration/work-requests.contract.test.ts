// WorkRequests on the PostgreSQL work queue passes the same contract as the
// fake, as the components' database user.
import { createPostgresOrchestratorStore } from "../../src/adapters/postgres-orchestrator-store.ts";
import { createQueueWorkRequests } from "../../src/adapters/queue-work-requests.ts";
import { workRequestsContract } from "../../src/testing/work-requests.contract.ts";
import { admin, pool, recreate, urlAs } from "./setup.ts";

const components = pool(urlAs("components"));
const inspect = admin();

workRequestsContract("PostgreSQL", async () => {
  await recreate();
  return {
    work: createQueueWorkRequests(components),
    transaction: createPostgresOrchestratorStore(components).transaction,
    enqueued: async () =>
      (
        await inspect<
          { id: string; type: string; attempt_limit: number | null }[]
        >`select id::text, type, attempt_limit from quatilo.work_items order by seq`
      ).map((r) => ({ id: r.id, type: r.type, attemptLimit: r.attempt_limit })),
  };
});
