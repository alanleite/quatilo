// SC-003, CI-002: a late finish of an attempt whose lease ran out is refused
// whatever the order of a new claim; a finish holding a valid lease locks the
// item first, so a concurrent claim does not get it; and a renewal that waits
// behind another transaction's lock until the lease has run out is refused.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { postgresWorkStore } from "../../src/adapters/postgres-work-store.ts";
import { claimWork } from "../../src/app/claim.ts";
import { enqueueWork } from "../../src/app/enqueue.ts";
import { finishWork } from "../../src/app/finish.ts";
import { renewWork } from "../../src/app/renew.ts";
import { sessionRunItem } from "../../src/testing/fixtures.ts";
import { connect, recreate } from "./setup.ts";

const types = ["session.run"];
const attemptLimit = 3;
const a = await connect({ max: 1 });
const b = await connect({ max: 1 });
const admin = await connect({ max: 1 });
const storeA = postgresWorkStore(a);
const storeB = postgresWorkStore(b);

afterAll(async () => {
  for (const pool of [a, b, admin]) await pool.end({ timeout: 5 });
});

beforeEach(async () => {
  await recreate(admin);
});

const commit = <T>(result: T) => ({ commit: true, result });

async function oneItem(leaseMs: number) {
  const event = sessionRunItem();
  await storeA.transaction(async (tx) =>
    commit(await enqueueWork(storeA, tx, [event])),
  );
  const { claimed } = await storeA.transaction(async (tx) =>
    commit(
      await claimWork(storeA, tx, {
        types,
        leaseMs,
        attemptLimit,
        claimer: "claimer-a",
      }),
    ),
  );
  if (claimed === null) throw new Error("not claimed");
  return claimed;
}

const finish = (store: typeof storeA, id: string, attempt: number) =>
  store.transaction(async (tx) =>
    commit(
      await finishWork(store, tx, {
        id,
        attempt,
        outcome: "succeeded",
        diagnostic: null,
        retry: true,
        attemptLimit,
      }),
    ),
  );

test("the lease runs out, a new claim commits, then the old finish is refused", async () => {
  const first = await oneItem(200);
  await Bun.sleep(300);
  const second = await storeB.transaction(async (tx) =>
    commit(
      await claimWork(storeB, tx, {
        types,
        leaseMs: 60_000,
        attemptLimit,
        claimer: "claimer-b",
      }),
    ),
  );
  expect(second.claimed?.attempt).toBe(2);
  expect(await finish(storeA, first.id, 1)).toEqual({ kind: "refused" });
});

test("the lease runs out and the old finish comes before any claim: refused too", async () => {
  const first = await oneItem(200);
  await Bun.sleep(300);
  expect(await finish(storeA, first.id, 1)).toEqual({ kind: "refused" });
});

test("a finish holding a valid lease locks the item; a concurrent claim does not get it", async () => {
  const first = await oneItem(400);
  let release!: () => void;
  const held = new Promise<void>((r) => {
    release = r;
  });
  let locked!: () => void;
  const lockedNow = new Promise<void>((r) => {
    locked = r;
  });
  const finishing = storeA.transaction(async (tx) => {
    const result = await finishWork(storeA, tx, {
      id: first.id,
      attempt: 1,
      outcome: "succeeded",
      diagnostic: null,
      retry: true,
      attemptLimit,
    });
    locked();
    await held;
    return commit(result);
  });
  await lockedNow;
  await Bun.sleep(500);
  const claim = await storeB.transaction(async (tx) =>
    commit(
      await claimWork(storeB, tx, {
        types,
        leaseMs: 60_000,
        attemptLimit,
        claimer: "claimer-b",
      }),
    ),
  );
  expect(claim.claimed).toBeNull();
  release();
  expect(await finishing).toMatchObject({
    kind: "finished",
    item: "completed",
  });
  const after = await storeB.transaction(async (tx) =>
    commit(
      await claimWork(storeB, tx, {
        types,
        leaseMs: 60_000,
        attemptLimit,
        claimer: "claimer-b",
      }),
    ),
  );
  expect(after.claimed).toBeNull();
});

test("a renewal waiting behind another transaction's lock until the lease ran out is refused", async () => {
  const first = await oneItem(400);
  let release!: () => void;
  const held = new Promise<void>((r) => {
    release = r;
  });
  let locked!: () => void;
  const lockedNow = new Promise<void>((r) => {
    locked = r;
  });
  const holder = admin.begin(async (tx) => {
    await tx`select id from quatilo.work_items where id = ${first.id} for update`;
    locked();
    await held;
  });
  await lockedNow;
  const renewal = storeA.transaction(async (tx) =>
    commit(
      await renewWork(storeA, tx, {
        id: first.id,
        attempt: 1,
        leaseMs: 60_000,
      }),
    ),
  );
  await Bun.sleep(600);
  release();
  await holder;
  expect(await renewal).toEqual({ kind: "refused" });
});

test("a finish committed whose answer was lost answers already when repeated, and changes nothing", async () => {
  const first = await oneItem(60_000);
  await finish(storeA, first.id, 1);
  const before = await admin`select * from quatilo.work_attempts`;
  expect(await finish(storeB, first.id, 1)).toEqual({
    kind: "already",
    ending: "completed",
    diagnostic: null,
  });
  expect(await admin`select * from quatilo.work_attempts`).toEqual(before);
});
