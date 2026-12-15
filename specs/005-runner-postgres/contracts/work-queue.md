# Contract: `@quatilo/work-queue`

The public entry of the package, `src/index.ts`. Every function runs inside a transaction the caller holds, opened with the store's `transaction`, so a requester's items and a Runner's facts commit with the queue's change. Expected failures are values, recognized by type guards; only defects throw (docs/architecture/code.md).

## Port: `WorkStore<Tx>`

```ts
type WorkStore<Tx> = Readonly<{
  transaction: <T>(work: (tx: Tx) => Promise<{ commit: boolean; result: T }>) => Promise<T>;
  insert: (tx: Tx, items: readonly WrittenWork[]) => Promise<"inserted" | { duplicate: string }>;
  lockNextClaimable: (tx: Tx, types: readonly string[]) => Promise<LockedItem | null>;
  lockItem: (tx: Tx, id: string) => Promise<LockedItem | null>;
  save: (tx: Tx, change: ItemChange) => Promise<void>;
  listen: (onWake: () => void) => Promise<() => Promise<void>>;
  isConnectionLost: (error: unknown) => boolean;
}>;
```

`LockedItem` is the item's row, its attempts and the database's time, read in a statement after the row lock is held. `ItemChange` is what a domain decision returns: the item's new state, attempt and lease, and the attempt rows to insert or end. The real adapter is `postgresWorkStore(sql)`; the fake and the contract suite are exported from `@quatilo/work-queue/testing`.

## Use cases

| Function | Answers |
| -------- | ------- |
| `enqueueWork(store, tx, items)` | The ids enqueued, or a `WorkRefused`: the contract's refusal, a fact type, a producer that is not an owner, or a duplicate id. A refused call stores none of its items; a duplicate found by PostgreSQL also leaves the transaction unable to commit, as `writeFacts` does |
| `claimWork(store, tx, { types, leaseMs, attemptLimit })` | `{ claimed: ClaimedItem \| null, expired: ExpiredAttempt[] }`: the item with its new attempt number, its lease end and the time left on it as the database measured it, and every attempt this claim ended because its lease ran out, each saying whether its item was given up |
| `renewWork(store, tx, { id, attempt, leaseMs })` | `renewed` with the new lease end and the time left on it, or `refused` (not current, lease run out, not claimed) |
| `finishWork(store, tx, { id, attempt, outcome, diagnostic, attemptLimit })` | `finished` with the item's new state (`completed`, `waiting` or `given-up`) and, when it ended, every attempt's ending; `already` with that attempt's recorded ending and diagnostic when it was already finished (`completed` or `failed`), checked before anything else; or `refused`, also for an attempt ended because its lease ran out |

`outcome` is `succeeded` or `failed`; only `succeeded` completes the item (FR-010).

## Rules every caller follows

- Lock order (FR-013): call the queue first, then `writeFacts`, in the same transaction.
- The work types a Runner claims must be registered with kind `work`; the queue refuses claims of unknown types as a defect.
- The attempt limit and the lease time are the caller's configuration; the queue keeps no settings.
