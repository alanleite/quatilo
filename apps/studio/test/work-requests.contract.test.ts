import { createFakeDatabase } from "../src/testing/fake-database.ts";
import { workRequestsContract } from "../src/testing/work-requests.contract.ts";
import { createFakeWorkRequests } from "../src/testing/work-requests.fake.ts";

workRequestsContract("fake", async () => {
  const db = createFakeDatabase();
  return {
    work: createFakeWorkRequests(db),
    transaction: db.transaction,
    enqueued: async () =>
      db.committed().work.map((w) => ({
        id: w.event.id as string,
        type: w.event.type as string,
        attemptLimit: w.attemptLimit,
      })),
  };
});
