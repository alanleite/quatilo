// Facts on the fact log (`@quatilo/fact-log`), in Studio's transaction.
import {
  isFactWriteRefused,
  postgresFactStore,
  writeFacts,
} from "@quatilo/fact-log";
import type { Sql, TransactionSql } from "postgres";
import type { Facts } from "../ports.ts";

export function createLogFacts(sql: Sql): Facts<TransactionSql> {
  const store = postgresFactStore(sql);
  return {
    async ofArtifact(tx, artifact) {
      return store.ofArtifact(tx, artifact);
    },
    async write(tx, events) {
      const written = await writeFacts(store, tx, events);
      if (isFactWriteRefused(written))
        throw new Error(
          `a fact was refused: ${JSON.stringify(written.refusal)}`,
        );
    },
    async ofFlowRun(tx, flowRun) {
      const facts = await store.ofFlowRun(tx, flowRun);
      return facts.map((fact) => ({
        type: fact.type as string,
        actorKind: (fact.actor as { kind: string }).kind,
        actorId: (fact.actor as { id: string }).id,
      }));
    },
  };
}
