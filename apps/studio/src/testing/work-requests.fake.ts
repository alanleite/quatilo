// The in-memory WorkRequests, on the shared fake database; it validates each
// event as the queue does.
import { validateEventForWrite } from "@quatilo/contracts";
import type { WorkRequests } from "../ports.ts";
import type { FakeDatabase, FakeTx } from "./fake-database.ts";

export function createFakeWorkRequests(
  _db: FakeDatabase,
): WorkRequests<FakeTx> {
  return {
    async enqueue(tx, event, attemptLimit) {
      const valid = validateEventForWrite(event);
      if (!valid.ok || valid.event.type !== "session.run")
        throw new Error(
          `work refused: ${JSON.stringify(valid.ok ? valid.event.type : valid.refusal)}`,
        );
      if (!Number.isInteger(attemptLimit) || attemptLimit < 1)
        throw new Error("an attempt limit must be a positive integer");
      tx.state.work.push({ event, attemptLimit });
    },
  };
}
