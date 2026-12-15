// The PostgreSQL adapter under concurrent writers and readers (US1-4, SC-002,
// FR-018): the write lock and the position row lock are our SQL. Readers here
// use the port directly, one fact per transaction; the reader's own logic is
// tested with the fakes. The result is checked as exact sets and orders,
// whatever the interleaving.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { postgresFactStore } from "../../src/adapters/postgres-store.ts";
import type { WrittenFact } from "../../src/domain/write.ts";
import { versionApproved } from "../../src/testing/fixtures.ts";
import { connect, freshDatabase, type Pool, positionOf } from "./setup.ts";

const writers = 8;
const factsPerWriter = 200;

let sql: Pool;
let readerPool: Pool;

beforeAll(async () => {
  sql = await freshDatabase({ max: 16 });
  readerPool = await connect({ max: 8 });
  await sql`create table quatilo.test_handled (
    seq bigserial primary key, reader text not null,
    fact_id uuid not null, order_number bigint not null)`;
});

afterAll(async () => {
  await readerPool?.end({ timeout: 5 });
  await sql?.end({ timeout: 5 });
});

test("every reader name handles each committed fact once, in order, and no rolled-back fact", async () => {
  const store = postgresFactStore(sql);
  const readerStore = postgresFactStore(readerPool);
  let reading = true;
  const read = async (name: string) => {
    while (reading) {
      const handled = await readerStore.transaction(async (tx) => {
        const position = await readerStore.lockPosition(tx, name);
        const fact = await readerStore.nextFact(tx, position);
        if (!fact) return { commit: true, result: false };
        await tx`insert into quatilo.test_handled (reader, fact_id, order_number)
            values (${name}, ${fact.id as string}, ${fact.order})`;
        await readerStore.movePosition(tx, name, fact.order);
        return { commit: true, result: true };
      });
      if (!handled) await Bun.sleep(20);
    }
  };
  const runs = ["a", "b", "c", "c"].map((name) => read(name));
  const fact = () => versionApproved() as unknown as WrittenFact;

  let writing = true;
  const violations: string[] = [];
  const observer = (async () => {
    let highest = 0;
    const seen = new Set<number>();
    while (writing) {
      const rows = await sql<{ order_number: string }[]>`
          select order_number from quatilo.facts order by order_number`;
      for (const row of rows) {
        const order = Number(row.order_number);
        if (seen.has(order)) continue;
        if (order < highest)
          violations.push(`fact ${order} appeared after fact ${highest}`);
        seen.add(order);
        highest = Math.max(highest, order);
      }
    }
  })();

  const committed: { id: string; order: number }[] = [];
  const rolledBack: string[] = [];
  await Promise.all(
    Array.from({ length: writers }, async () => {
      for (let i = 0; i < factsPerWriter; i++) {
        const result = await store.transaction(async (tx) => ({
          commit: true,
          result: await store.append(tx, [fact()]),
        }));
        if (result.ok) committed.push(...result.appended);
        if (i % 5 === 4) {
          const event = fact();
          rolledBack.push(event.id);
          await store.transaction(async (tx) => ({
            commit: false,
            result: await store.append(tx, [event]),
          }));
        }
      }
    }),
  );
  writing = false;
  await observer;

  const last = Math.max(...committed.map((fact) => fact.order));
  const deadline = performance.now() + 30_000;
  for (const name of ["a", "b", "c"])
    while ((await positionOf(sql, name)) !== last) {
      if (performance.now() > deadline)
        throw new Error(`reader ${name} did not reach fact ${last}`);
      await Bun.sleep(20);
    }
  reading = false;
  await Promise.all(runs);

  expect(violations).toEqual([]);
  expect(committed).toHaveLength(writers * factsPerWriter);
  const expected = [...committed]
    .sort((x, y) => x.order - y.order)
    .map((fact) => fact.id);
  for (const name of ["a", "b", "c"]) {
    const handled = await sql<{ fact_id: string; order_number: string }[]>`
        select fact_id::text as fact_id, order_number from quatilo.test_handled
        where reader = ${name} order by seq`;
    expect(handled.map((row) => row.fact_id)).toEqual(expected);
  }
  const [leaked] = await sql<{ count: number }[]>`
      select count(*)::int as count from quatilo.test_handled
      where fact_id::text = any(${rolledBack}::text[])`;
  expect(leaked?.count).toBe(0);
}, 60_000);
