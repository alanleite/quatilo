// WorkRequests on the PostgreSQL work queue passes the same contract as the
// fake, as Studio's database user.
import { createPostgresStudioStore } from "../../src/adapters/postgres-studio-store.ts";
import { createQueueWorkRequests } from "../../src/adapters/queue-work-requests.ts";
import { workRequestsContract } from "../../src/testing/work-requests.contract.ts";
import { admin, pool, recreate, urlAs } from "./setup.ts";

const studio = pool(urlAs("studio"));
const inspect = admin();

workRequestsContract("PostgreSQL", async () => {
  await recreate();
  return {
    work: createQueueWorkRequests(studio),
    transaction: createPostgresStudioStore(studio).transaction,
    enqueued: async () =>
      (
        await inspect<
          { id: string; type: string; attempt_limit: number | null }[]
        >`
          select id::text, type, attempt_limit from quatilo.work_items order by seq`
      ).map((r) => ({ id: r.id, type: r.type, attemptLimit: r.attempt_limit })),
  };
});
