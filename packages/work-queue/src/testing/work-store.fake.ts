// An in-memory work store that keeps the promises of the PostgreSQL adapter:
// changes visible only on commit, a lock per item held until the transaction
// ends, a claim that skips items another transaction holds, a duplicate id
// that aborts the transaction, wake-ups after a commit that stored items, and
// a clock the test moves. It passes the same contract suite.
import type { WrittenWork } from "../domain/items.ts";
import {
  type AttemptRow,
  type ItemChange,
  type ItemRow,
  isClaimable,
  type LockedItem,
} from "../domain/lease.ts";
import type { WorkStore } from "../ports.ts";

export type FakeTx = Readonly<{ id: number }>;

type Entry = Readonly<{ item: ItemRow; attempts: readonly AttemptRow[] }>;

type TxState = {
  status: "open" | "aborted" | "ended";
  changed: Map<string, Entry>;
  inserted: boolean;
};

export type FakeWorkStore = Readonly<{
  store: WorkStore<FakeTx>;
  /** The time the store reads, in milliseconds since the epoch. */
  now: () => number;
  /** Moves the store's clock forward. */
  advance: (ms: number) => void;
  /** Every committed item and its attempts. */
  entry: (id: string) => Entry | undefined;
  /** Wakes every listener without a new item. */
  wake: () => void;
}>;

const lowered = (id: string) => id.toLowerCase();

export function createFakeWorkStore(start = 1_800_000_000_000): FakeWorkStore {
  const committed = new Map<string, Entry>();
  const states = new Map<FakeTx, TxState>();
  const holders = new Map<string, FakeTx>();
  const waiting = new Map<string, (() => void)[]>();
  const listeners = new Set<() => void>();
  let clock = start;
  let seq = 0;
  let nextTx = 0;

  const state = (tx: FakeTx): TxState => {
    const found = states.get(tx);
    if (!found) throw new Error("unknown fake transaction");
    if (found.status === "aborted")
      throw Object.assign(new Error("current transaction is aborted"), {
        code: "25P02",
      });
    if (found.status === "ended") throw new Error("the transaction ended");
    return found;
  };

  const view = (tx: FakeTx, id: string): Entry | undefined =>
    state(tx).changed.get(id) ?? committed.get(id);

  const locked = (entry: Entry): LockedItem => ({
    item: entry.item,
    attempts: [...entry.attempts].toSorted((a, b) => a.attempt - b.attempt),
    now: clock,
  });

  const release = (tx: FakeTx) => {
    for (const [id, holder] of [...holders])
      if (holder === tx) {
        holders.delete(id);
        const next = waiting.get(id)?.shift();
        next?.();
      }
  };

  const acquire = async (tx: FakeTx, id: string): Promise<void> => {
    for (;;) {
      const holder = holders.get(id);
      if (holder === undefined || holder === tx) {
        holders.set(id, tx);
        return;
      }
      await new Promise<void>((resolve) => {
        const queue = waiting.get(id) ?? [];
        queue.push(resolve);
        waiting.set(id, queue);
      });
    }
  };

  const store: WorkStore<FakeTx> = {
    async transaction(work) {
      nextTx += 1;
      const tx: FakeTx = { id: nextTx };
      const txState: TxState = {
        status: "open",
        changed: new Map(),
        inserted: false,
      };
      states.set(tx, txState);
      try {
        const { commit, result } = await work(tx);
        if (commit && txState.status === "aborted")
          throw Object.assign(new Error("current transaction is aborted"), {
            code: "25P02",
          });
        if (commit) {
          for (const [id, entry] of txState.changed) committed.set(id, entry);
          if (txState.inserted) for (const wake of listeners) wake();
        }
        return result;
      } finally {
        txState.status = "ended";
        release(tx);
      }
    },

    async insert(tx, items: readonly WrittenWork[], attemptLimit) {
      const txState = state(tx);
      const duplicate = items.find(
        (item) =>
          committed.has(lowered(item.id)) ||
          txState.changed.has(lowered(item.id)),
      );
      if (duplicate) {
        txState.status = "aborted";
        return { duplicate: lowered(duplicate.id) };
      }
      for (const item of items) {
        seq += 1;
        const id = lowered(item.id);
        txState.changed.set(id, {
          item: {
            id,
            seq,
            event: structuredClone({
              ...item,
              id,
              ...(item.causedBy === undefined
                ? {}
                : { causedBy: lowered(item.causedBy) }),
            }),
            state: "waiting",
            attempt: 0,
            leaseEndsAt: null,
            failedAttempts: 0,
            attemptLimit,
          },
          attempts: [],
        });
      }
      txState.inserted = true;
      return "inserted";
    },

    async lockNextClaimable(tx, types) {
      const txState = state(tx);
      const ids = new Set([...committed.keys(), ...txState.changed.keys()]);
      const candidates = [...ids]
        .map((id) => view(tx, id))
        .filter((entry): entry is Entry => entry !== undefined)
        .filter(
          (entry) =>
            types.includes(entry.item.event.type as string) &&
            isClaimable(entry.item, clock) &&
            (holders.get(entry.item.id) ?? tx) === tx,
        )
        .toSorted((a, b) => a.item.seq - b.item.seq);
      const first = candidates[0];
      if (first === undefined) return null;
      holders.set(first.item.id, tx);
      return locked(first);
    },

    async lockItem(tx, id) {
      // An item another transaction inserted is invisible until it commits.
      if (view(tx, lowered(id)) === undefined) return null;
      await acquire(tx, lowered(id));
      const entry = view(tx, lowered(id));
      if (entry === undefined) return null;
      return locked(entry);
    },

    async save(tx, change: ItemChange) {
      const txState = state(tx);
      const entry = view(tx, change.id);
      if (entry === undefined) throw new Error(`no item ${change.id}`);
      if (holders.get(change.id) !== tx)
        throw new Error(`item ${change.id} is not locked by this transaction`);
      const changed = new Map(change.attempts.map((a) => [a.attempt, a]));
      const attempts: readonly AttemptRow[] = [
        // As the adapter, a saved attempt never changes who claimed it.
        ...entry.attempts.map((a) => {
          const row = changed.get(a.attempt);
          return row === undefined ? a : { ...row, claimedBy: a.claimedBy };
        }),
        ...change.attempts.filter(
          (row) => !entry.attempts.some((a) => a.attempt === row.attempt),
        ),
      ];
      txState.changed.set(change.id, {
        item: {
          ...entry.item,
          state: change.state,
          attempt: change.attempt,
          leaseEndsAt: change.leaseEndsAt,
          failedAttempts: change.failedAttempts,
        },
        attempts,
      });
    },

    async listen(onWake) {
      listeners.add(onWake);
      return async () => {
        listeners.delete(onWake);
      };
    },

    isConnectionLost: () => false,
  };

  return {
    store,
    now: () => clock,
    advance: (ms) => {
      clock += ms;
    },
    entry: (id) => committed.get(lowered(id)),
    wake: () => {
      for (const wake of listeners) wake();
    },
  };
}
