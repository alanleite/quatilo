import { type CurrentEvent, readEvent } from "@quatilo/contracts";
import type { FactReadRefused } from "../domain/errors.ts";
import { type StoredFact, stoppedAt } from "../domain/reader.ts";

export function readFacts(
  facts: readonly StoredFact[],
): readonly CurrentEvent[] | FactReadRefused {
  const events: CurrentEvent[] = [];
  for (const fact of facts) {
    const result = readEvent(fact);
    if (!result.ok)
      return {
        kind: "fact-read-refused",
        fact: stoppedAt(fact),
        refusal: result.refusal,
      };
    events.push(result.event);
  }
  return events;
}
