import { type FactWriteRefused, factWriteRefused } from "../domain/errors.ts";
import {
  type Appended,
  decideWrite,
  duplicateRefusal,
} from "../domain/write.ts";
import type { FactStore } from "../ports.ts";

/**
 * Writes facts inside a transaction the caller holds (research R7). The whole
 * call is decided before anything is stored; a refused call stores none of its
 * facts and returns a `FactWriteRefused`. What the rest of the caller's
 * transaction did, and whether it commits, is the caller's decision; an id the
 * store already holds leaves the transaction unable to commit.
 */
export async function writeFacts<Tx>(
  store: FactStore<Tx>,
  tx: Tx,
  events: readonly unknown[],
): Promise<readonly Appended[] | FactWriteRefused> {
  const decision = decideWrite(events);
  if (!decision.ok) return factWriteRefused(decision.refusal);
  if (decision.facts.length === 0) return [];
  const result = await store.append(tx, decision.facts);
  if (!result.ok)
    return factWriteRefused(
      duplicateRefusal(decision.facts, result.duplicateId),
    );
  return result.appended;
}
