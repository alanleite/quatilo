import { createFakeDatabase } from "../src/testing/fake-database.ts";
import { workRequestsContract } from "../src/testing/work-requests.contract.ts";
import { createFakeWorkRequests } from "../src/testing/work-requests.fake.ts";

workRequestsContract("fake", async () => {
  const db = createFakeDatabase();
  return {
    work: createFakeWorkRequests(db),
    transaction: db.transaction,
    enqueued: async () =>
      db.committed().work.map((e) => ({
        id: e.id as string,
        type: e.type as string,
        attemptLimit: null,
      })),
  };
});
