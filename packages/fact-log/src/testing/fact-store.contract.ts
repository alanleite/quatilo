// The contract every fact store passes: the in-memory fake
// (test/fact-store.contract.test.ts) and the PostgreSQL adapter against a real
// database (test/integration/fact-store.contract.test.ts).
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { readEvent } from "@quatilo/contracts";
import type { StoredFact } from "../domain/reader.ts";
import type { WrittenFact } from "../domain/write.ts";
import type { FactStore } from "../ports.ts";
import { type RawEvent, versionApproved } from "./fixtures.ts";

export type FactStoreHarness<Tx> = Readonly<{
  store: FactStore<Tx>;
  /** Stages a handler's own work in `tx`, kept only if it commits. */
  record: (tx: Tx, value: string) => Promise<void>;
  /** The work of committed transactions, in commit order. */
  records: () => Promise<readonly string[]>;
  /** Makes `tx` lose its connection, and returns once it is lost. */
  loseConnection: (tx: Tx) => Promise<void>;
  /** Ends what one test opened. */
  dispose: () => Promise<void>;
}>;

const written = (overrides?: RawEvent) =>
  versionApproved(overrides) as unknown as WrittenFact;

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

/** Whether `promise` is still pending after `ms`. */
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

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}

export function factStoreSuite<Tx>(
  name: string,
  setup: () => Promise<FactStoreHarness<Tx>>,
  teardown: () => Promise<void> = async () => {},
) {
  describe(`fact store contract: ${name}`, () => {
    let h: FactStoreHarness<Tx>;
    let store: FactStore<Tx>;

    beforeEach(async () => {
      h = await setup();
      store = h.store;
    });
    afterEach(async () => {
      await h.dispose();
    });
    afterAll(teardown);

    async function all(): Promise<StoredFact[]> {
      return store.transaction(async (tx) => {
        const facts: StoredFact[] = [];
        let after = 0;
        for (;;) {
          const next = await store.nextFact(tx, after);
          if (!next) return commit(facts);
          facts.push(next);
          after = next.order;
        }
      });
    }

    test("reads pending subject and cause facts without locking reader positions", async () => {
      const cause = crypto.randomUUID();
      const one = written({ artifact: "subject" });
      const two = written({ artifact: "other", causedBy: cause });
      await store.transaction(async (tx) => {
        await store.append(tx, [one, two]);
        const pending = await store.pending(tx, "reader", "subject", [cause]);
        expect(pending.map((fact) => fact.id)).toEqual([one.id, two.id]);
        await store.lockPosition(tx, "reader");
        await store.movePosition(tx, "reader", pending[0]?.order ?? 0);
        expect(
          (await store.pending(tx, "reader", "subject", [cause])).map(
            (fact) => fact.id,
          ),
        ).toEqual([two.id]);
        return commit(null);
      });
      const pending = await store.transaction(async (tx) =>
        rollback(await store.pending(tx, "reader", "subject", [cause])),
      );
      expect(pending.map((fact) => fact.id)).toEqual([two.id]);
    });

    async function append(facts: readonly WrittenFact[]) {
      return store.transaction(async (tx) =>
        commit(await store.append(tx, facts)),
      );
    }

    test("filtered histories preserve order, transaction visibility and rollback", async () => {
      const a = written({ artifact: "artifact-a", flowRun: "flow-a" });
      const b = written({ artifact: "artifact-b", flowRun: "flow-b" });
      await append([a, b]);
      const c = written({ artifact: "artifact-a", flowRun: "flow-a" });
      await store.transaction(async (tx) => {
        await store.append(tx, [c]);
        expect(
          (await store.ofArtifact(tx, "artifact-a")).map((f) => f.id),
        ).toEqual([a.id, c.id]);
        expect((await store.ofFlowRun(tx, "flow-a")).map((f) => f.id)).toEqual([
          a.id,
          c.id,
        ]);
        return rollback(undefined);
      });
      await store.transaction(async (tx) => {
        expect(
          (await store.ofArtifact(tx, "artifact-a")).map((f) => f.id),
        ).toEqual([a.id]);
        expect(await store.ofFlowRun(tx, "none")).toEqual([]);
        return rollback(undefined);
      });
    });

    test("starting at the end is atomic and never moves an existing position", async () => {
      await append([written(), written()]);
      const positions = await Promise.all([
        store.startAtEnd("new"),
        store.startAtEnd("new"),
      ]);
      expect(positions[0]).toBe(positions[1]);
      expect(positions[0]).toBeGreaterThan(0);
      await append([written()]);
      expect(await store.startAtEnd("new")).toBe(positions[0]);
    });

    test("stored facts are visible after commit, in order, in the read form", async () => {
      const a = written();
      const b = written();
      const result = await append([a, b]);
      if (!result.ok) throw new Error("expected ok");
      expect(result.appended.map((fact) => fact.id)).toEqual([a.id, b.id]);
      const [first, second] = result.appended.map((fact) => fact.order);
      expect(first).toBeGreaterThan(0);
      expect(second).toBeGreaterThan(first as number);
      const stored = await all();
      expect(stored.map((fact) => fact.id)).toEqual([a.id, b.id]);
      expect(stored.map((fact) => fact.order)).toEqual([first, second]);
      for (const fact of stored) expect(readEvent(fact).ok).toBe(true);
    });

    test("a rolled-back append is never visible, and later numbers are higher", async () => {
      const lost = written();
      const lostOrder = await store.transaction(async (tx) => {
        const result = await store.append(tx, [lost]);
        return rollback(result.ok ? (result.appended[0]?.order ?? 0) : 0);
      });
      const kept = written();
      const result = await append([kept]);
      if (!result.ok) throw new Error("expected ok");
      expect(result.appended[0]?.order).toBeGreaterThan(lostOrder);
      expect((await all()).map((fact) => fact.id)).toEqual([kept.id]);
    });

    test("work that throws rolls back and the error comes back", async () => {
      const fact = written();
      const error = await rejection(
        store.transaction(async (tx) => {
          await store.append(tx, [fact]);
          throw new Error("defect");
        }),
      );
      expect((error as Error).message).toBe("defect");
      expect(await all()).toEqual([]);
    });

    test("an id already stored is reported, and its transaction cannot commit", async () => {
      const upper = written({ id: crypto.randomUUID().toUpperCase() });
      const first = await append([upper]);
      if (!first.ok) throw new Error("expected ok");
      expect(first.appended[0]?.id).toBe(upper.id);
      expect(typeof first.appended[0]?.order).toBe("number");

      const fresh = written();
      let duplicate: unknown;
      const error = await rejection(
        store.transaction(async (tx) => {
          duplicate = await store.append(tx, [
            fresh,
            { ...upper, id: upper.id.toLowerCase() },
          ]);
          return commit(undefined);
        }),
      );
      expect(duplicate).toEqual({
        ok: false,
        duplicateId: upper.id.toLowerCase(),
      });
      expect(store.isConnectionLost(error)).toBe(false);
      // A uuid is stored and read back in lowercase.
      expect((await all()).map((fact) => fact.id)).toEqual([
        upper.id.toLowerCase(),
      ]);
    });

    test("an id repeated in one append, in any case, is reported and nothing is stored", async () => {
      const fact = written();
      const duplicate = await store.transaction(async (tx) =>
        rollback(
          await store.append(tx, [
            fact,
            { ...fact, id: fact.id.toUpperCase() },
          ]),
        ),
      );
      expect(duplicate).toEqual({
        ok: false,
        duplicateId: fact.id.toLowerCase(),
      });
      expect(await all()).toEqual([]);
    });

    test("a live transaction is alive", async () => {
      expect(
        await store.transaction(async (tx) => commit(await store.isAlive(tx))),
      ).toBe(true);
    });

    test("the instant of a fact is kept, read back in UTC with microseconds", async () => {
      await append([
        written({ time: "2026-12-03T12:00:05.123456-03:00" }),
        written({ time: "2026-12-03T15:00:06Z" }),
      ]);
      expect((await all()).map((fact) => fact.time)).toEqual([
        "2026-12-03T15:00:05.123456Z",
        "2026-12-03T15:00:06.000000Z",
      ]);
    });

    test("a position starts at 0 and moves only with its committed transaction", async () => {
      await store.transaction(async (tx) => {
        expect(await store.lockPosition(tx, "r")).toBe(0);
        await store.movePosition(tx, "r", 7);
        await h.record(tx, "kept");
        return commit(undefined);
      });
      await store.transaction(async (tx) => {
        expect(await store.lockPosition(tx, "r")).toBe(7);
        await store.movePosition(tx, "r", 9);
        await h.record(tx, "dropped");
        return rollback(undefined);
      });
      await store.transaction(async (tx) => {
        expect(await store.lockPosition(tx, "r")).toBe(7);
        expect(await store.lockPosition(tx, "other")).toBe(0);
        return commit(undefined);
      });
      expect(await h.records()).toEqual(["kept"]);
    });

    test("a second transaction waits for a locked position (CI-005)", async () => {
      // The position exists and is committed first, so only the lock can make
      // the second transaction wait.
      await store.transaction(async (tx) => {
        await store.lockPosition(tx, "c");
        return commit(undefined);
      });
      const held = gate();
      const locked = gate();
      const first = store.transaction(async (tx) => {
        await store.lockPosition(tx, "c");
        locked.open();
        await held.opened;
        await store.movePosition(tx, "c", 5);
        return commit(undefined);
      });
      await locked.opened;
      const second = store.transaction(async (tx) =>
        commit(await store.lockPosition(tx, "c")),
      );
      expect(await pendingAfter(second, 200)).toBe(true);
      held.open();
      await first;
      expect(await second).toBe(5);
    });

    test("a second append waits for an open one, so numbers follow visibility (CI-001)", async () => {
      const held = gate();
      const wrote = gate();
      const a = written();
      const b = written();
      let aOrder = 0;
      const first = store.transaction(async (tx) => {
        const result = await store.append(tx, [a]);
        if (result.ok) aOrder = result.appended[0]?.order ?? 0;
        wrote.open();
        await held.opened;
        return commit(undefined);
      });
      await wrote.opened;
      const second = append([b]);
      expect(await pendingAfter(second, 200)).toBe(true);
      expect(await all()).toEqual([]);
      held.open();
      await first;
      const result = await second;
      expect(result.ok && result.appended[0]?.order).toBeGreaterThan(aOrder);
      expect((await all()).map((fact) => fact.id)).toEqual([a.id, b.id]);
    });

    test("listeners wake within a second of a commit that stored facts, never after a rollback", async () => {
      let wakes = 0;
      const unlisten = await store.listen(() => {
        wakes += 1;
      });
      try {
        await store.transaction(async (tx) =>
          rollback(await store.append(tx, [written()])),
        );
        await Bun.sleep(300);
        expect(wakes).toBe(0);
        await append([written(), written()]);
        const deadline = performance.now() + 1000;
        while (wakes === 0 && performance.now() < deadline) await Bun.sleep(5);
        expect(wakes).toBe(1);
        await Bun.sleep(200);
        expect(wakes).toBe(1);
      } finally {
        await unlisten();
      }
      await append([written()]);
      await Bun.sleep(300);
      expect(wakes).toBe(1);
    });

    test("a lost connection fails the transaction as lost and stores nothing", async () => {
      const fact = written();
      let alive: boolean | undefined;
      let later: unknown;
      // A store may fail the transaction as soon as the connection is lost,
      // while its work still runs, so the test waits for the work too.
      let work: Promise<void> = Promise.resolve();
      const error = await rejection(
        store.transaction(async (tx) => {
          work = (async () => {
            await store.append(tx, [fact]);
            await h.loseConnection(tx);
            alive = await store.isAlive(tx);
            later = await rejection(store.nextFact(tx, 0));
          })();
          await work;
          return commit(undefined);
        }),
      );
      await work;
      expect(alive).toBe(false);
      expect(store.isConnectionLost(later)).toBe(true);
      expect(store.isConnectionLost(error)).toBe(true);
      expect(store.isConnectionLost(new Error("boom"))).toBe(false);
      expect(await all()).toEqual([]);
    });
  });
}
