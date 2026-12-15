// WorkRequests on the work queue (`@quatilo/work-queue`), in Studio's
// transaction, with the round's attempt limit.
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
    async enqueue(tx, event, attemptLimit) {
      const enqueued = await enqueueWork(store, tx, [event], { attemptLimit });
      if (isWorkRefused(enqueued))
        throw new Error(`work refused: ${JSON.stringify(enqueued.refusal)}`);
    },
  };
}
