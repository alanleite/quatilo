// Pure decisions about writing facts (research R7).
import {
  eventTypes,
  validateEventForWrite,
  type WrittenEvent,
} from "@quatilo/contracts";
import type { WriteRefusal } from "./errors.ts";

/** A fact in the written form, already validated by the contract. */
export type WrittenFact = WrittenEvent;

/** A stored fact's id, as the caller wrote it, and its order number. */
export type Appended = Readonly<{ id: string; order: number }>;

/** What a store answers to an append. */
export type AppendResult =
  | Readonly<{ ok: true; appended: readonly Appended[] }>
  | Readonly<{ ok: false; duplicateId: string }>;

const factTypes: ReadonlySet<string> = new Set(
  eventTypes.filter((info) => info.kind === "fact").map((info) => info.type),
);

export type WriteDecision =
  | Readonly<{ ok: true; facts: readonly WrittenFact[] }>
  | Readonly<{ ok: false; refusal: WriteRefusal }>;

/** A uuid is the same id whatever the case of its letters. */
const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Validates a whole call before anything is stored: every event must pass the
 * contract's written form, be a fact and have an id no other event of the call
 * has. The first refusal refuses the call.
 */
export function decideWrite(events: readonly unknown[]): WriteDecision {
  return events.reduce<WriteDecision>(
    (decision, input) => {
      if (!decision.ok) return decision;
      const result = validateEventForWrite(input);
      if (!result.ok) return { ok: false, refusal: result.refusal };
      const event = result.event;
      if (!factTypes.has(event.type))
        return {
          ok: false,
          refusal: { category: "not-a-fact", id: event.id, type: event.type },
        };
      if (decision.facts.some((fact) => sameId(fact.id, event.id)))
        return {
          ok: false,
          refusal: { category: "duplicate", id: event.id, type: event.type },
        };
      return { ok: true, facts: [...decision.facts, event] };
    },
    { ok: true, facts: [] },
  );
}

/** The refusal for an id the store already holds, named as the caller wrote it. */
export function duplicateRefusal(
  facts: readonly WrittenFact[],
  storedId: string,
): WriteRefusal {
  const fact = facts.find((candidate) => sameId(candidate.id, storedId));
  return {
    category: "duplicate",
    id: fact?.id ?? storedId,
    type: fact?.type ?? "",
  };
}
