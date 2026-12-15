// The contract every work store passes: the in-memory fake
// (test/work-store.contract.test.ts) and the PostgreSQL adapter against a
// real database (test/integration/work-store.contract.test.ts).
import { afterEach, describe, expect, test } from "bun:test";
import type { WrittenWork } from "../domain/items.ts";
import type { ItemChange, LockedItem } from "../domain/lease.ts";
import type { WorkStore } from "../ports.ts";
import { sessionRunItem } from "./fixtures.ts";

export type WorkStoreHarness<Tx> = Readonly<{
  store: WorkStore<Tx>;
  /** Ends what one test opened. */
  dispose: () => Promise<void>;
}>;

const item = () => sessionRunItem() as unknown as WrittenWork;
const commit = <T>(result: T) => ({ commit: true, result });
const rollback = <T>(result: T) => ({ commit: false, result });

/** A promise a test resolves by hand. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

async function pendingAfter(promise: Promise<unknown>, ms: number) {
  let settled = false;
  promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  await Bun.sleep(ms);
  return !settled;
}

const claimedChange = (
  locked: LockedItem,
  leaseEndsAt: number,
): ItemChange => ({
  id: locked.item.id,
  state: "claimed",
  attempt: locked.item.attempt + 1,
  leaseEndsAt,
  failedAttempts: locked.item.failedAttempts,
  attempts: [
    {
      attempt: locked.item.attempt + 1,
      claimedAt: locked.now,
      leaseEndsAt,
      endedAt: null,
      ending: null,
      diagnostic: null,
      claimedBy: "claimer-a",
    },
  ],
});

export function workStoreSuite<Tx>(
  name: string,
  setup: () => Promise<WorkStoreHarness<Tx>>,
) {
  describe(`work store contract: ${name}`, () => {
    let disposers: (() => Promise<void>)[] = [];
    const open = async () => {
      const h = await setup();
      disposers.push(h.dispose);
      return h;
    };
    afterEach(async () => {
      for (const dispose of disposers) await dispose();
      disposers = [];
    });

    test("an inserted item is stored waiting on commit, with no attempt, and nothing is stored on rollback", async () => {
      const { store } = await open();
      const kept = item();
      const dropped = item();
      await store.transaction(async (tx) =>
        commit(await store.insert(tx, [kept], null)),
      );
      await store.transaction(async (tx) =>
        rollback(await store.insert(tx, [dropped], null)),
      );
      await store.transaction(async (tx) => {
        const found = await store.lockItem(tx, kept.id);
        expect(found?.item).toMatchObject({
          id: kept.id,
          state: "waiting",
          attempt: 0,
          leaseEndsAt: null,
          failedAttempts: 0,
        });
        expect(found?.item.event).toMatchObject({
          id: kept.id,
          type: "session.run",
          producer: "studio",
          flowRun: "flow-run-7",
          payload: kept.payload,
        });
        expect(found?.attempts).toEqual([]);
        expect(await store.lockItem(tx, dropped.id)).toBeNull();
        return commit(null);
      });
    });

    test("an id already stored is a duplicate and the transaction cannot commit", async () => {
      const { store } = await open();
      const first = item();
      await store.transaction(async (tx) =>
        commit(await store.insert(tx, [first], null)),
      );
      let answer: unknown;
      const attempt = store.transaction(async (tx) => {
        answer = await store.insert(tx, [{ ...item(), id: first.id }], null);
        return commit(null);
      });
      await expect(attempt).rejects.toBeDefined();
      expect(answer).toEqual({ duplicate: first.id.toLowerCase() });
    });

    test("an item inserted by an open transaction is invisible to others", async () => {
      const { store } = await open();
      const hidden = item();
      const inserted = gate();
      const done = gate();
      const writer = store.transaction(async (tx) => {
        await store.insert(tx, [hidden], null);
        inserted.open();
        await done.opened;
        return rollback(null);
      });
      await inserted.opened;
      await store.transaction(async (tx) => {
        expect(await store.lockItem(tx, hidden.id)).toBeNull();
        expect(await store.lockNextClaimable(tx, ["session.run"])).toBeNull();
        return commit(null);
      });
      done.open();
      await writer;
    });

    test("the claim takes the oldest claimable item of the asked types", async () => {
      const { store } = await open();
      const first = item();
      const second = item();
      await store.transaction(async (tx) =>
        commit(await store.insert(tx, [first, second], null)),
      );
      await store.transaction(async (tx) => {
        expect(await store.lockNextClaimable(tx, ["no.such-type"])).toBeNull();
        const locked = await store.lockNextClaimable(tx, ["session.run"]);
        expect(locked?.item.id).toBe(first.id);
        return rollback(null);
      });
    });

    test("the claim skips an item another transaction holds, and lockItem waits for it", async () => {
      const { store } = await open();
      const first = item();
      const second = item();
      await store.transaction(async (tx) =>
        commit(await store.insert(tx, [first, second], null)),
      );
      const held = gate();
      const release = gate();
      const holder = store.transaction(async (tx) => {
        const locked = await store.lockNextClaimable(tx, ["session.run"]);
        expect(locked?.item.id).toBe(first.id);
        await store.save(
          tx,
          claimedChange(
            locked as LockedItem,
            (locked as LockedItem).now + 60_000,
          ),
        );
        held.open();
        await release.opened;
        return commit(null);
      });
      await held.opened;
      await store.transaction(async (tx) => {
        const locked = await store.lockNextClaimable(tx, ["session.run"]);
        expect(locked?.item.id).toBe(second.id);
        return rollback(null);
      });
      const waiter = store.transaction(async (tx) =>
        commit(await store.lockItem(tx, first.id)),
      );
      expect(await pendingAfter(waiter, 200)).toBe(true);
      release.open();
      await holder;
      const seen = await waiter;
      // It reads what the holder committed, at a time after the wait.
      expect(seen?.item.state).toBe("claimed");
      expect(seen?.attempts).toHaveLength(1);
      expect(seen?.now ?? 0).toBeGreaterThanOrEqual(
        seen?.attempts[0]?.claimedAt ?? 0,
      );
    });

    test("a claimed item is claimable only once its lease has run out", async () => {
      const { store } = await open();
      const valid = item();
      const expired = item();
      await store.transaction(async (tx) =>
        commit(await store.insert(tx, [valid, expired], null)),
      );
      await store.transaction(async (tx) => {
        const a = (await store.lockItem(tx, valid.id)) as LockedItem;
        await store.save(tx, claimedChange(a, a.now + 60_000));
        const b = (await store.lockItem(tx, expired.id)) as LockedItem;
        await store.save(tx, claimedChange(b, b.now - 1));
        return commit(null);
      });
      await store.transaction(async (tx) => {
        const locked = await store.lockNextClaimable(tx, ["session.run"]);
        expect(locked?.item.id).toBe(expired.id);
        expect(locked?.item.state).toBe("claimed");
        return rollback(null);
      });
    });

    test("an item keeps its requester's attempt limit, or none", async () => {
      const { store } = await open();
      const limited = item();
      const plain = item();
      await store.transaction(async (tx) => {
        await store.insert(tx, [limited], 2);
        return commit(await store.insert(tx, [plain], null));
      });
      await store.transaction(async (tx) => {
        expect((await store.lockItem(tx, limited.id))?.item.attemptLimit).toBe(
          2,
        );
        expect((await store.lockItem(tx, plain.id))?.item.attemptLimit).toBe(
          null,
        );
        return rollback(null);
      });
    });

    test("a saved change records every attempt with its claim time, lease, end, ending and claimer, which a later save never changes (CI-002)", async () => {
      const { store } = await open();
      const one = item();
      await store.transaction(async (tx) =>
        commit(await store.insert(tx, [one], null)),
      );
      const claimedAt = await store.transaction(async (tx) => {
        const locked = (await store.lockItem(tx, one.id)) as LockedItem;
        await store.save(tx, claimedChange(locked, locked.now + 1000));
        return commit(locked.now);
      });
      await store.transaction(async (tx) => {
        const locked = (await store.lockItem(tx, one.id)) as LockedItem;
        const row = locked.attempts[0];
        if (row === undefined) throw new Error("no attempt");
        await store.save(tx, {
          id: one.id,
          state: "waiting",
          attempt: 1,
          leaseEndsAt: null,
          failedAttempts: 1,
          attempts: [
            {
              ...row,
              endedAt: locked.now,
              ending: "failed",
              diagnostic: "timeout",
              claimedBy: "claimer-b",
            },
          ],
        });
        return commit(null);
      });
      await store.transaction(async (tx) => {
        const locked = (await store.lockItem(tx, one.id)) as LockedItem;
        expect(locked.item).toMatchObject({
          state: "waiting",
          attempt: 1,
          leaseEndsAt: null,
          failedAttempts: 1,
        });
        expect(locked.attempts).toHaveLength(1);
        const [row] = locked.attempts;
        expect(row?.attempt).toBe(1);
        expect(Math.abs((row?.claimedAt ?? 0) - claimedAt)).toBeLessThan(2);
        expect(
          Math.abs((row?.leaseEndsAt ?? 0) - (claimedAt + 1000)),
        ).toBeLessThan(2);
        expect(row?.endedAt).not.toBeNull();
        expect(row?.ending).toBe("failed");
        expect(row?.diagnostic).toBe("timeout");
        expect(row?.claimedBy).toBe("claimer-a");
        return rollback(null);
      });
    });

    test("listeners wake after a commit that stored items, not after a rollback", async () => {
      const { store } = await open();
      let wakes = 0;
      const stop = await store.listen(() => {
        wakes += 1;
      });
      try {
        await store.transaction(async (tx) =>
          rollback(await store.insert(tx, [item()], null)),
        );
        await Bun.sleep(300);
        expect(wakes).toBe(0);
        await store.transaction(async (tx) =>
          commit(await store.insert(tx, [item()], null)),
        );
        const deadline = Date.now() + 2000;
        while (wakes === 0 && Date.now() < deadline) await Bun.sleep(20);
        expect(wakes).toBeGreaterThan(0);
      } finally {
        await stop();
      }
    });
  });
}
