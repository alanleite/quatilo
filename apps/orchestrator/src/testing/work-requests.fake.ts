// The in-memory WorkRequests, on the shared fake database; it validates each
// work item as the work queue does.
import { validateEventForWrite } from "@quatilo/contracts";
import type { WorkRequests } from "../ports.ts";
import type { FakeDatabase, FakeTx } from "./fake-database.ts";

export function createFakeWorkRequests(
  _db: FakeDatabase,
): WorkRequests<FakeTx> {
  return {
    async enqueue(tx, event) {
      const checked = validateEventForWrite(event);
      if (!checked.ok || event.type !== "session.run")
        throw new Error(
          `work refused: ${JSON.stringify(checked.ok ? event.type : checked.refusal)}`,
        );
      tx.state.work.push(event);
    },
  };
}
