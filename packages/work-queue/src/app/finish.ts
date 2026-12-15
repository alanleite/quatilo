import { type AttemptEnd, decideFinish } from "../domain/lease.ts";
import type { WorkStore } from "../ports.ts";

export type Finish =
  | Readonly<{
      kind: "finished";
      item: "waiting" | "completed" | "given-up";
      attempts: readonly AttemptEnd[] | null;
    }>
  | Readonly<{
      kind: "already";
      ending: "completed" | "failed";
      diagnostic: string | null;
    }>
  | Readonly<{ kind: "refused" }>;

/**
 * Finishes the current attempt with its outcome (FR-008 to FR-011): only
 * `succeeded` completes the item, and a failure the taker does not retry
 * gives it up at once. Finishing again an attempt already finished
 * answers how it ended and stores nothing.
 */
export async function finishWork<Tx>(
  store: WorkStore<Tx>,
  tx: Tx,
  options: Readonly<{
    id: string;
    attempt: number;
    outcome: "succeeded" | "failed";
    diagnostic: string | null;
    /** Whether a failed attempt may be tried again; false gives the item up now. */
    retry: boolean;
    attemptLimit: number;
  }>,
): Promise<Finish> {
  const decision = decideFinish(await store.lockItem(tx, options.id), options);
  if (decision.kind !== "finished") return decision;
  await store.save(tx, decision.change);
  return {
    kind: "finished",
    item: decision.item,
    attempts: decision.attempts,
  };
}
