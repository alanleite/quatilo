// The in-memory Facts, on the shared fake database; it validates each fact
// as the fact log does.
import { validateEventForWrite } from "@quatilo/contracts";
import type { Facts } from "../ports.ts";
import type { FakeDatabase, FakeTx } from "./fake-database.ts";

export function createFakeFacts(_db: FakeDatabase): Facts<FakeTx> {
  return {
    async ofArtifact(tx, artifact) {
      return tx.state.facts.filter((fact) => fact.artifact === artifact);
    },
    async write(tx, events) {
      for (const event of events) {
        const valid = validateEventForWrite(event);
        if (
          !valid.ok ||
          !valid.event.type.match(
            /^((artifact|flow-run|version|round|step)\.|artifact-file\.added$|execution-run\.(restart-requested|resolution-requested)$)/,
          )
        )
          throw new Error(
            `a fact was refused: ${JSON.stringify(valid.ok ? valid.event.type : valid.refusal)}`,
          );
      }
      tx.state.facts.push(...events);
    },
    async ofFlowRun(tx, flowRun) {
      return tx.state.facts
        .filter((f) => f.flowRun === flowRun)
        .map((f) => {
          const actor = f.actor as { kind: string; id: string };
          return {
            type: f.type as string,
            actorKind: actor.kind,
            actorId: actor.id,
          };
        });
    },
  };
}
