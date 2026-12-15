// The use cases on the fake store and its clock (spec 005, US2).
import { describe, expect, test } from "bun:test";
import { claimWork } from "../../src/app/claim.ts";
import { enqueueWork } from "../../src/app/enqueue.ts";
import { finishWork } from "../../src/app/finish.ts";
import { renewWork } from "../../src/app/renew.ts";
import { isWorkRefused } from "../../src/domain/errors.ts";
import { sessionRunItem } from "../../src/testing/fixtures.ts";
import {
  createFakeWorkStore,
  type FakeTx,
} from "../../src/testing/work-store.fake.ts";

const leaseMs = 120_000;
const attemptLimit = 3;
const types = ["session.run"];

function queue() {
  const fake = createFakeWorkStore();
  const { store } = fake;
  const inTx = <T>(work: (tx: FakeTx) => Promise<T>) =>
    store.transaction(async (tx) => ({ commit: true, result: await work(tx) }));
  return {
    fake,
    enqueue: (events: unknown[], options: { attemptLimit?: number } = {}) =>
      inTx((tx) => enqueueWork(store, tx, events, options)),
    claim: (limit = attemptLimit) =>
      inTx((tx) =>
        claimWork(store, tx, {
          types,
          leaseMs,
          attemptLimit: limit,
          claimer: "runner-a",
        }),
      ),
    renew: (id: string, attempt: number) =>
      inTx((tx) => renewWork(store, tx, { id, attempt, leaseMs })),
    finish: (
      id: string,
      attempt: number,
      outcome: "succeeded" | "failed",
      limit = attemptLimit,
      retry = true,
    ) =>
      inTx((tx) =>
        finishWork(store, tx, {
          id,
          attempt,
          outcome,
          diagnostic: outcome === "failed" ? "timeout" : null,
          retry,
          attemptLimit: limit,
        }),
      ),
  };
}

describe("the work queue", () => {
  test("enqueue, claim, renew and complete one item", async () => {
    const q = queue();
    const one = sessionRunItem();
    expect(await q.enqueue([one])).toEqual([one.id as string]);
    const { claimed } = await q.claim();
    expect(claimed).toMatchObject({ id: one.id, attempt: 1, leftMs: leaseMs });
    expect((await q.claim()).claimed).toBeNull();
    q.fake.advance(60_000);
    expect(await q.renew(one.id as string, 1)).toMatchObject({
      kind: "renewed",
      leaseEndsAt: q.fake.now() + leaseMs,
    });
    q.fake.advance(100_000);
    expect(await q.finish(one.id as string, 1, "succeeded")).toEqual({
      kind: "finished",
      item: "completed",
      attempts: [
        {
          attempt: 1,
          ending: "completed",
          diagnostic: null,
          claimedBy: "runner-a",
        },
      ],
    });
    expect((await q.claim()).claimed).toBeNull();
  });

  test("a refused enqueue stores nothing", async () => {
    const q = queue();
    const good = sessionRunItem();
    expect(
      isWorkRefused(await q.enqueue([good, sessionRunItem({ payload: {} })])),
    ).toBe(true);
    expect((await q.claim()).claimed).toBeNull();
  });

  test("a failed attempt returns the item for a new attempt, and the limit gives it up", async () => {
    const q = queue();
    const one = sessionRunItem();
    await q.enqueue([one]);
    const id = one.id as string;
    for (const n of [1, 2]) {
      expect((await q.claim()).claimed?.attempt).toBe(n);
      expect(await q.finish(id, n, "failed")).toMatchObject({
        item: "waiting",
      });
    }
    expect((await q.claim()).claimed?.attempt).toBe(3);
    expect(await q.finish(id, 3, "failed")).toMatchObject({ item: "given-up" });
    expect((await q.claim()).claimed).toBeNull();
  });

  test("a failure that is not to be retried gives the item up at once; it is never claimed again", async () => {
    const q = queue();
    const one = sessionRunItem();
    await q.enqueue([one]);
    const id = one.id as string;
    expect((await q.claim()).claimed?.attempt).toBe(1);
    expect(await q.finish(id, 1, "failed", attemptLimit, false)).toMatchObject({
      kind: "finished",
      item: "given-up",
      attempts: [{ attempt: 1, ending: "failed" }],
    });
    expect((await q.claim()).claimed).toBeNull();
  });

  test("an item's own lower limit gives it up before the taker's", async () => {
    const q = queue();
    const one = sessionRunItem();
    await q.enqueue([one], { attemptLimit: 2 });
    const id = one.id as string;
    expect((await q.claim()).claimed?.attempt).toBe(1);
    expect(await q.finish(id, 1, "failed")).toMatchObject({ item: "waiting" });
    expect((await q.claim()).claimed?.attempt).toBe(2);
    expect(await q.finish(id, 2, "failed")).toMatchObject({ item: "given-up" });
    expect((await q.claim()).claimed).toBeNull();
  });

  test("an item's own limit never raises the taker's", async () => {
    const q = queue();
    const one = sessionRunItem();
    await q.enqueue([one], { attemptLimit: 5 });
    const id = one.id as string;
    expect((await q.claim(1)).claimed?.attempt).toBe(1);
    expect(await q.finish(id, 1, "failed", 1)).toMatchObject({
      item: "given-up",
    });
  });

  test("an item's own limit applies when a lease runs out", async () => {
    const q = queue();
    const one = sessionRunItem();
    await q.enqueue([one], { attemptLimit: 1 });
    await q.claim();
    q.fake.advance(leaseMs);
    const next = await q.claim();
    expect(next.claimed).toBeNull();
    expect(next.expired).toMatchObject([{ attempt: 1, item: "given-up" }]);
  });

  test("a lease that runs out is found by the next claim, counted, and the old attempt is refused", async () => {
    const q = queue();
    const one = sessionRunItem();
    await q.enqueue([one]);
    const id = one.id as string;
    await q.claim();
    q.fake.advance(leaseMs);
    expect(await q.renew(id, 1)).toEqual({ kind: "refused" });
    expect(await q.finish(id, 1, "succeeded")).toEqual({ kind: "refused" });
    const second = await q.claim();
    expect(second.expired).toMatchObject([{ attempt: 1, item: "waiting" }]);
    expect(second.claimed?.attempt).toBe(2);
    expect(await q.finish(id, 1, "succeeded")).toEqual({ kind: "refused" });
    expect(q.fake.entry(id)?.item.failedAttempts).toBe(1);
  });

  test("an item whose last lease ran out is given up by the claim, which moves on to the next item", async () => {
    const q = queue();
    const first = sessionRunItem();
    const second = sessionRunItem();
    await q.enqueue([first, second]);
    await q.claim(1);
    q.fake.advance(leaseMs);
    const next = await q.claim(1);
    expect(next.expired).toMatchObject([
      {
        attempt: 1,
        item: "given-up",
        attempts: [{ attempt: 1, ending: "lease-expired" }],
      },
    ]);
    expect(next.claimed?.id).toBe(second.id as string);
  });

  test("finishing again answers already, with the first ending, and changes nothing", async () => {
    const q = queue();
    const one = sessionRunItem();
    await q.enqueue([one]);
    const id = one.id as string;
    await q.claim();
    await q.finish(id, 1, "failed");
    await q.claim();
    expect(await q.finish(id, 1, "succeeded")).toEqual({
      kind: "already",
      ending: "failed",
      diagnostic: "timeout",
    });
    expect(q.fake.entry(id)?.item).toMatchObject({
      state: "claimed",
      attempt: 2,
      failedAttempts: 1,
    });
  });

  test("a claim of an unknown type is a defect", async () => {
    const { fake } = queue();
    await expect(
      fake.store.transaction(async (tx) => ({
        commit: false,
        result: await claimWork(fake.store, tx, {
          types: ["no.such-type"],
          leaseMs,
          attemptLimit,
          claimer: "runner-a",
        }),
      })),
    ).rejects.toThrow(/not a work type/);
  });

  test("a claim with an empty claimer is a defect", async () => {
    const { fake } = queue();
    await expect(
      fake.store.transaction(async (tx) => ({
        commit: false,
        result: await claimWork(fake.store, tx, {
          types,
          leaseMs,
          attemptLimit,
          claimer: "",
        }),
      })),
    ).rejects.toThrow(/claimer/);
  });
});
