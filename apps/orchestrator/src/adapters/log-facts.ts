// Facts on the fact log (`@quatilo/fact-log`), in the Orchestrator's
// transaction: its own facts written, an artifact's facts read by the indexed
// artifact column, and its reader's first position.
import {
  isFactWriteRefused,
  isFactReadRefused,
  postgresFactStore,
  readFacts,
  writeFacts,
} from "@quatilo/fact-log";
import type { Sql, TransactionSql } from "postgres";
import type { Facts } from "../ports.ts";

export function createLogFacts(sql: Sql): Facts<TransactionSql> {
  const store = postgresFactStore(sql);
  return {
    async write(tx, events) {
      const written = await writeFacts(store, tx, events);
      if (isFactWriteRefused(written))
        throw new Error(
          `a fact was refused: ${JSON.stringify(written.refusal)}`,
        );
    },
    async ofArtifact(tx, artifact) {
      const events = readFacts(await store.ofArtifact(tx, artifact));
      if (isFactReadRefused(events)) return events;
      return events.map((event) => ({
        id: event.id,
        order: event.order,
        type: event.type,
        flowRun: event.flowRun ?? null,
        actorKind: event.actor.kind,
        actorId: event.actor.id,
        causedBy: event.causedBy ?? null,
        payload: event.payload,
      }));
    },
    async startAtEnd(reader) {
      return store.startAtEnd(reader);
    },
  };
}
