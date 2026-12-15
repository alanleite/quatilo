import { decideRenew } from "../domain/lease.ts";
import type { WorkStore } from "../ports.ts";

export type Renewal =
  | Readonly<{ kind: "renewed"; leaseEndsAt: number; leftMs: number }>
  | Readonly<{ kind: "refused" }>;

/** Renews the lease of the current attempt; anything else is refused (FR-007, FR-008). */
export async function renewWork<Tx>(
  store: WorkStore<Tx>,
  tx: Tx,
  options: Readonly<{ id: string; attempt: number; leaseMs: number }>,
): Promise<Renewal> {
  const decision = decideRenew(await store.lockItem(tx, options.id), options);
  if (decision.kind === "refused") return decision;
  await store.save(tx, decision.change);
  return {
    kind: "renewed",
    leaseEndsAt: decision.leaseEndsAt,
    leftMs: decision.leftMs,
  };
}
