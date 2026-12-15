import { type WorkRefused, workRefused } from "../domain/errors.ts";
import { decideEnqueue } from "../domain/items.ts";
import type { WorkStore } from "../ports.ts";

/**
 * Enqueues work items inside a transaction the caller holds (FR-003). The
 * whole call is decided before anything is stored; a refused call stores none
 * of its items. An id the store already holds leaves the transaction unable
 * to commit, as `writeFacts` does.
 */
export async function enqueueWork<Tx>(
  store: WorkStore<Tx>,
  tx: Tx,
  events: readonly unknown[],
  options: Readonly<{ attemptLimit?: number }> = {},
): Promise<readonly string[] | WorkRefused> {
  const attemptLimit = options.attemptLimit ?? null;
  if (
    attemptLimit !== null &&
    (!Number.isInteger(attemptLimit) || attemptLimit < 1)
  )
    throw new Error(`an attempt limit must be a positive integer`);
  const decision = decideEnqueue(events);
  if (!decision.ok) return workRefused(decision.refusal);
  if (decision.items.length === 0) return [];
  const inserted = await store.insert(tx, decision.items, attemptLimit);
  if (inserted !== "inserted") {
    const item = decision.items.find(
      (i) => i.id.toLowerCase() === inserted.duplicate.toLowerCase(),
    );
    return workRefused({
      category: "duplicate",
      id: item?.id ?? inserted.duplicate,
      type: item?.type ?? "",
    });
  }
  return decision.items.map((item) => item.id);
}
