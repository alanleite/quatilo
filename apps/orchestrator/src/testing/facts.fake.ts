// The in-memory Facts, on the shared fake database; it validates each fact
// as the fact log does. `seed` writes facts of other components, such as
// Studio's, as the fact log would hold them.
import { readEvent, validateEventForWrite } from "@quatilo/contracts";
import type { ArtifactFact } from "../domain/approval.ts";
import type { Event } from "../domain/facts.ts";
import type { Facts } from "../ports.ts";
import type { FakeDatabase, FakeTx } from "./fake-database.ts";

const valid = (event: Event): Event => {
  const checked = validateEventForWrite(event);
  if (!checked.ok)
    throw new Error(`a fact was refused: ${JSON.stringify(checked.refusal)}`);
  return event;
};

export type FakeFacts = Facts<FakeTx> &
  Readonly<{
    seed: (tx: FakeTx, events: readonly Event[]) => void;
    seedRaw: (tx: FakeTx, events: readonly Event[]) => void;
  }>;

export function createFakeFacts(db: FakeDatabase): FakeFacts {
  const append = (tx: FakeTx, events: readonly Event[]) => {
    for (const event of events)
      tx.state.facts.push({
        order: tx.state.facts.length + 1,
        event: valid(event),
      });
  };
  return {
    async write(tx, events) {
      for (const e of events)
        if (e.producer !== "orchestrator")
          throw new Error(
            `a fact was refused: ${String(e.type)} is not the Orchestrator's`,
          );
      append(tx, events);
    },
    seed: append,
    seedRaw(tx, events) {
      for (const event of events)
        tx.state.facts.push({ order: tx.state.facts.length + 1, event });
    },
    async ofArtifact(tx, artifact) {
      const facts: ArtifactFact[] = [];
      for (const f of tx.state.facts.filter(
        (entry) => entry.event.artifact === artifact,
      )) {
        const read = readEvent({ ...f.event, order: f.order });
        if (!read.ok)
          return {
            kind: "fact-read-refused" as const,
            fact: {
              order: f.order,
              ...(typeof f.event.id === "string" ? { id: f.event.id } : {}),
              ...(typeof f.event.type === "string"
                ? { type: f.event.type }
                : {}),
              ...(typeof f.event.version === "number"
                ? { version: f.event.version }
                : {}),
            },
            refusal: read.refusal,
          };
        facts.push({
          id: read.event.id,
          order: read.event.order,
          type: read.event.type,
          flowRun: read.event.flowRun ?? null,
          actorKind: read.event.actor.kind,
          actorId: read.event.actor.id,
          causedBy: read.event.causedBy ?? null,
          payload: read.event.payload,
        });
      }
      return facts;
    },
    async startAtEnd(reader) {
      return db.transaction(async (tx) => {
        const position =
          tx.state.positions.get(reader) ?? tx.state.facts.length;
        tx.state.positions.set(reader, position);
        return { commit: true, result: position };
      });
    },
  };
}
