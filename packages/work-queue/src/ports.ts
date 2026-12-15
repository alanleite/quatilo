// The work queue's port, types only: a record of functions passed as a
// parameter. It has a real adapter in `adapters/`, an in-memory fake in
// `testing/work-store.fake.ts` and a contract suite in
// `testing/work-store.contract.ts` that both pass (docs/architecture/code.md).
import type { WrittenWork } from "./domain/items.ts";
import type { ItemChange, LockedItem } from "./domain/lease.ts";

/**
 * Where work items and their attempts are stored. `Tx` is the store's
 * transaction, which the caller also uses for its own changes, such as facts.
 */
export type WorkStore<Tx> = Readonly<{
  /**
   * Runs `work` in one transaction and returns its `result`: commits when it
   * answers `commit: true`, rolls back when it answers `commit: false` or
   * throws (a defect or a lost connection, which it rethrows).
   */
  transaction: <T>(
    work: (tx: Tx) => Promise<Readonly<{ commit: boolean; result: T }>>,
  ) => Promise<T>;
  /**
   * Stores validated items, waiting, and wakes takers on commit. An id
   * already stored stores nothing and leaves the transaction unable to commit.
   */
  insert: (
    tx: Tx,
    items: readonly WrittenWork[],
    /** The requester's attempt limit for every item, or null for the taker's. */
    attemptLimit: number | null,
  ) => Promise<"inserted" | Readonly<{ duplicate: string }>>;
  /**
   * Locks the oldest claimable item of these types, skipping any another
   * transaction holds, and reads it; null when there is none.
   */
  lockNextClaimable: (
    tx: Tx,
    types: readonly string[],
  ) => Promise<LockedItem | null>;
  /** Locks one item, waiting for another transaction that holds it, and reads it; null when it does not exist. */
  lockItem: (tx: Tx, id: string) => Promise<LockedItem | null>;
  /** Saves a change to an item locked in the same transaction. */
  save: (tx: Tx, change: ItemChange) => Promise<void>;
  /** Calls `onWake` after each commit that stored items; returns how to stop. */
  listen: (onWake: () => void) => Promise<() => Promise<void>>;
  /** Whether a thrown error means the connection was lost, so the outcome is unknown. */
  isConnectionLost: (error: unknown) => boolean;
}>;
