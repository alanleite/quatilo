// WorkRequests on the work queue (`@quatilo/work-queue`), in the
// Orchestrator's transaction, with the Runner's attempt limit.
import {
  enqueueWork,
  isWorkRefused,
  postgresWorkStore,
} from "@quatilo/work-queue";
import type { Sql, TransactionSql } from "postgres";
import type { WorkRequests } from "../ports.ts";

export function createQueueWorkRequests(
  sql: Sql,
): WorkRequests<TransactionSql> {
  const store = postgresWorkStore(sql);
  return {
    async enqueue(tx, event) {
      const enqueued = await enqueueWork(store, tx, [event]);
      if (isWorkRefused(enqueued))
        throw new Error(`work refused: ${JSON.stringify(enqueued.refusal)}`);
    },
  };
}
