import { isWorkType } from "../domain/items.ts";
import {
  type ClaimedItem,
  decideClaim,
  type ExpiredAttempt,
} from "../domain/lease.ts";
import type { WorkStore } from "../ports.ts";

export type Claim = Readonly<{
  claimed: ClaimedItem | null;
  /** Attempts this claim ended because their lease ran out, each to be recorded in the same transaction. */
  expired: readonly ExpiredAttempt[];
}>;

/**
 * Claims the oldest claimable item of these types inside the caller's
 * transaction (FR-006). An item whose last attempt's lease ran out at the
 * limit is given up on the way, and the claim moves on to the next one.
 */
export async function claimWork<Tx>(
  store: WorkStore<Tx>,
  tx: Tx,
  options: Readonly<{
    types: readonly string[];
    leaseMs: number;
    attemptLimit: number;
    /** Who claims, stored with each attempt this claim starts; the queue never reads it. */
    claimer: string;
  }>,
): Promise<Claim> {
  if (options.claimer === "") throw new Error("the claimer must not be empty");
  const unknown = options.types.filter((type) => !isWorkType(type));
  if (unknown.length > 0)
    throw new Error(`not a work type: ${unknown.join(", ")}`);
  const expired: ExpiredAttempt[] = [];
  for (;;) {
    const locked = await store.lockNextClaimable(tx, options.types);
    if (locked === null) return { claimed: null, expired };
    const decision = decideClaim(locked, options);
    if (decision.change === null)
      throw new Error(`the store gave an item that is not claimable`);
    await store.save(tx, decision.change);
    if (decision.expired !== null) expired.push(decision.expired);
    if (decision.claimed !== null)
      return { claimed: decision.claimed, expired };
  }
}
