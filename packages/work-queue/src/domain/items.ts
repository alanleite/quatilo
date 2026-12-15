// Which items a call may enqueue (spec 005, FR-003, FR-004): every one passes
// the contract's written form, is of a work type, and has an id no other item
// of the call has. The contract already checks that the producer is one of
// the type's owners.
import {
  eventTypes,
  validateEventForWrite,
  type WrittenEvent,
} from "@quatilo/contracts";
import type { EnqueueRefusal } from "./errors.ts";

/** A work item in the written form, validated by the contract. */
export type WrittenWork = WrittenEvent;

const workTypes: ReadonlySet<string> = new Set(
  eventTypes.filter((info) => info.kind === "work").map((info) => info.type),
);

/** Whether a type is a registered work type. */
export const isWorkType = (type: string): boolean => workTypes.has(type);

export type EnqueueDecision =
  | Readonly<{ ok: true; items: readonly WrittenWork[] }>
  | Readonly<{ ok: false; refusal: EnqueueRefusal }>;

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function decideEnqueue(events: readonly unknown[]): EnqueueDecision {
  return events.reduce<EnqueueDecision>(
    (decision, input) => {
      if (!decision.ok) return decision;
      const result = validateEventForWrite(input);
      if (!result.ok) return { ok: false, refusal: result.refusal };
      const event = result.event;
      if (!workTypes.has(event.type))
        return {
          ok: false,
          refusal: { category: "not-work", id: event.id, type: event.type },
        };
      if (decision.items.some((item) => sameId(item.id, event.id)))
        return {
          ok: false,
          refusal: { category: "duplicate", id: event.id, type: event.type },
        };
      return { ok: true, items: [...decision.items, event] };
    },
    { ok: true, items: [] },
  );
}
