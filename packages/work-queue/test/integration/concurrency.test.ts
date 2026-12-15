// SC-002, CI-001: four claimers on their own connections drain 400 items, some
// attempts failing and some leases left to run out. Every item ends exactly
// once, attempt numbers are unique and increasing, and no two attempts of an
// item held a valid lease at the same time.
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Sql } from "postgres";
import { postgresWorkStore } from "../../src/adapters/postgres-work-store.ts";
import { claimWork } from "../../src/app/claim.ts";
import { enqueueWork } from "../../src/app/enqueue.ts";
import { finishWork } from "../../src/app/finish.ts";
import { sessionRunItem } from "../../src/testing/fixtures.ts";
import { connect, recreate } from "./setup.ts";

const items = 400;
const leaseMs = 300;
const attemptLimit = 3;
const types = ["session.run"];
let admin: Sql;
let pools: Sql[] = [];

beforeAll(async () => {
  admin = await connect({ max: 1 });
  await recreate(admin);
  pools = await Promise.all([1, 2, 3, 4].map(() => connect({ max: 1 })));
});

afterAll(async () => {
  for (const pool of [...pools, admin]) await pool.end({ timeout: 5 });
});

test("4 claimers, 400 items: each ends once, attempts never overlap", async () => {
  const store = postgresWorkStore(admin);
  const events = Array.from({ length: items }, () => sessionRunItem());
  await store.transaction(async (tx) => ({
    commit: true,
    result: await enqueueWork(store, tx, events),
  }));
  let step = 0;
  const held: string[] = [];
  const claimer = async (pool: Sql) => {
    const s = postgresWorkStore(pool);
    for (;;) {
      const { claimed } = await s.transaction(async (tx) => ({
        commit: true,
        result: await claimWork(s, tx, {
          types,
          leaseMs,
          attemptLimit,
          claimer: "claimer-a",
        }),
      }));
      if (claimed === null) {
        const [left] = await pool<{ n: number }[]>`
          select count(*)::int as n from quatilo.work_items
          where state in ('waiting', 'claimed')`;
        if ((left?.n ?? 0) === 0) return;
        await Bun.sleep(20);
        continue;
      }
      held.push(`${claimed.id}#${claimed.attempt}`);
      step += 1;
      // One in seven lets its lease run out; one in five fails; the rest succeed.
      if (step % 7 === 0) continue;
      const outcome = step % 5 === 0 ? "failed" : "succeeded";
      await s.transaction(async (tx) => ({
        commit: true,
        result: await finishWork(s, tx, {
          id: claimed.id,
          attempt: claimed.attempt,
          outcome,
          diagnostic: outcome === "failed" ? "session-error" : null,
          retry: true,
          attemptLimit,
        }),
      }));
    }
  };
  await Promise.all(pools.map(claimer));

  // No two claims ever received the same attempt of the same item.
  expect(new Set(held).size).toBe(held.length);
  const states = await admin<{ state: string; n: number }[]>`
    select state, count(*)::int as n from quatilo.work_items group by state`;
  const total = states.reduce((sum, row) => sum + row.n, 0);
  expect(total).toBe(items);
  expect(
    states.every(
      (row) => row.state === "completed" || row.state === "given-up",
    ),
  ).toBe(true);
  const attempts = await admin<
    {
      item_id: string;
      attempt: number;
      claimed_at: Date;
      lease_ends_at: Date;
      ended_at: Date | null;
      ending: string | null;
    }[]
  >`select item_id::text, attempt, claimed_at, lease_ends_at, ended_at, ending
    from quatilo.work_attempts order by item_id, attempt`;
  const byItem = Map.groupBy(attempts, (a) => a.item_id);
  for (const list of byItem.values()) {
    expect(list.map((a) => a.attempt)).toEqual(list.map((_, i) => i + 1));
    expect(list.every((a) => a.ending !== null)).toBe(true);
    expect(
      list.filter((a) => a.ending === "completed").length,
    ).toBeLessThanOrEqual(1);
    // Each attempt's hold ended (by its end or its lease) before the next was claimed.
    for (let i = 1; i < list.length; i++) {
      const before = list[i - 1];
      const after = list[i];
      if (!before || !after) continue;
      const held = Math.min(
        before.lease_ends_at.getTime(),
        (before.ended_at ?? before.lease_ends_at).getTime(),
      );
      expect(after.claimed_at.getTime()).toBeGreaterThanOrEqual(held);
    }
  }
}, 120_000);
