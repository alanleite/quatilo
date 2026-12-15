import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { postgresFactStore } from "../../src/adapters/postgres-store.ts";
import type { WrittenFact } from "../../src/domain/write.ts";
import { versionApproved } from "../../src/testing/fixtures.ts";
import { freshDatabase, insertRaw, type Pool } from "./setup.ts";

let sql: Pool;

beforeAll(async () => {
  sql = await freshDatabase();
});

/** Appends facts through the adapter and returns what it stored. */
async function appendFacts(events: Record<string, unknown>[]) {
  const store = postgresFactStore(sql);
  const result = await store.transaction(async (tx) => ({
    commit: true,
    result: await store.append(tx, events as unknown as WrittenFact[]),
  }));
  if (!result.ok) throw new Error("unexpected duplicate");
  return result.appended;
}

afterAll(async () => {
  await sql?.end({ timeout: 5 });
});

async function codeOf(query: Promise<unknown>) {
  try {
    await query;
  } catch (error) {
    const { code, constraint_name } = error as {
      code?: string;
      constraint_name?: string;
    };
    return { code, constraint: constraint_name };
  }
  return { code: "accepted" };
}

describe("the facts table (US1-1, FR-001, FR-002)", () => {
  test("each envelope field has its own column, the payload is jsonb", async () => {
    const columns = await sql<{ column_name: string; data_type: string }[]>`
      select column_name, data_type from information_schema.columns
      where table_schema = 'quatilo' and table_name = 'facts'
      order by ordinal_position`;
    expect(
      columns.map((column) => [column.column_name, column.data_type]),
    ).toEqual([
      ["order_number", "bigint"],
      ["id", "uuid"],
      ["type", "text"],
      ["version", "integer"],
      ["time", "timestamp with time zone"],
      ["producer", "text"],
      ["actor_kind", "text"],
      ["actor_id", "text"],
      ["artifact", "text"],
      ["artifact_version", "text"],
      ["flow_run", "text"],
      ["caused_by", "uuid"],
      ["payload", "jsonb"],
    ]);
  });

  test("a written fact gets its order number from the database", async () => {
    const event = versionApproved();
    const [written] = await appendFacts([event]);
    const [row] = await sql`
      select order_number, actor_kind, actor_id, artifact_version, payload,
        jsonb_typeof(payload) as payload_type
      from quatilo.facts where id = ${event.id as string}`;
    expect(row).toEqual({
      order_number: String(written?.order),
      actor_kind: "person",
      actor_id: "person-ana",
      artifact_version: "flow-run-7/plan/3",
      payload: {
        step: "plan",
        number: 3,
        roles: ["engineering"],
        counts: true,
        snapshot: {},
      },
      payload_type: "object",
    });
    expect(written?.order).toBeGreaterThan(0);
  });
});

test("the read form gives the instant in UTC with microseconds", async () => {
  const event = versionApproved({ time: "2026-12-03T12:00:05.123456-03:00" });
  await appendFacts([event]);
  // Read through the adapter, as a reader reads it.
  const store = postgresFactStore(sql);
  const stored = await store.transaction(async (tx) => {
    let next = await store.nextFact(tx, 0);
    while (next && next.id !== (event.id as string).toLowerCase())
      next = await store.nextFact(tx, next.order);
    return { commit: true, result: next };
  });
  expect(stored?.id).toBe((event.id as string).toLowerCase());
  expect(stored?.time).toBe("2026-12-03T15:00:05.123456Z");
});

describe("facts are never changed (US1-7, SC-005, CI-002)", () => {
  test("update, delete and truncate are refused and change nothing", async () => {
    const { id } = await insertRaw(sql);
    const before = await sql`select * from quatilo.facts where id = ${id}`;
    expect(
      await codeOf(sql`update quatilo.facts set type = 'x' where id = ${id}`),
    ).toEqual({ code: "P0001", constraint: undefined });
    expect(
      await codeOf(sql`delete from quatilo.facts where id = ${id}`),
    ).toEqual({ code: "P0001", constraint: undefined });
    expect(await codeOf(sql`truncate quatilo.facts`)).toEqual({
      code: "P0001",
      constraint: undefined,
    });
    expect(await sql`select * from quatilo.facts where id = ${id}`).toEqual(
      before,
    );
  });
});

describe("approvals come from people (US1-9, FR-006, CI-003)", () => {
  for (const kind of ["component", "agent-session"])
    test(`a version.approved by a ${kind} inserted directly is refused`, async () => {
      expect(await codeOf(insertRaw(sql, { actor_kind: kind }))).toEqual({
        code: "23514",
        constraint: "version_approved_by_person",
      });
    });

  test("other fact types may come from any actor", async () => {
    expect(
      await codeOf(
        insertRaw(sql, { type: "session.finished", actor_kind: "component" }),
      ),
    ).toEqual({ code: "accepted" });
  });
});

test("launch decisions require a Studio writer and a person actor", async () => {
  expect(
    await codeOf(
      insertRaw(sql, {
        type: "launch.decision-requested",
        actor_kind: "component",
      }),
    ),
  ).toEqual({ code: "23514", constraint: "launch_decision_by_person" });
  const rejected = await codeOf(
    sql.begin(async (tx) => {
      await tx`set local role quatilo_components`;
      await tx`insert into quatilo.facts (id, type, version, time, producer, actor_kind, actor_id, payload)
      values (${crypto.randomUUID()}, 'launch.decision-requested', 1, now(), 'studio', 'person', 'ana', '{}'::jsonb)`;
    }),
  );
  expect(rejected.code).toBe("42501");
});

test("reader positions refuse an empty name and a negative position (FR-013)", async () => {
  const insert = (reader: string, order: number) =>
    codeOf(
      sql`insert into quatilo.reader_positions (reader, last_order) values (${reader}, ${order})`,
    );
  expect(await insert("", 0)).toEqual({
    code: "23514",
    constraint: "reader_positions_reader_check",
  });
  expect(await insert("r", -1)).toEqual({
    code: "23514",
    constraint: "reader_positions_last_order_check",
  });
  await sql`insert into quatilo.reader_positions (reader) values ('fresh')`;
  const [row] =
    await sql`select last_order from quatilo.reader_positions where reader = 'fresh'`;
  expect(row?.last_order).toBe("0");
});

describe("lookups by artifact, actor and flow run (FR-005)", () => {
  test("the three indexes exist with their columns", async () => {
    const indexes = await sql<{ indexname: string; indexdef: string }[]>`
      select indexname, indexdef from pg_indexes
      where schemaname = 'quatilo' and tablename = 'facts'
        and indexname like 'facts\\_%\\_idx'
      order by indexname`;
    expect(
      indexes.map((index) => [
        index.indexname,
        /\((.*)\)/.exec(index.indexdef)?.[1],
      ]),
    ).toEqual([
      ["facts_actor_idx", "actor_kind, actor_id, order_number"],
      ["facts_artifact_idx", "artifact, order_number"],
      ["facts_flow_run_idx", "flow_run, order_number"],
    ]);
  });

  test("each lookup uses its index", async () => {
    const plans = await sql.begin(async (tx) => {
      await tx`set local enable_seqscan = off`;
      const explain = async (query: string) =>
        (await tx.unsafe(`explain ${query}`))
          .map((row) => Object.values(row)[0])
          .join("\n");
      return [
        await explain(
          "select * from quatilo.facts where artifact = 'plan-42' order by order_number",
        ),
        await explain(
          "select * from quatilo.facts where actor_kind = 'person' and actor_id = 'person-ana' order by order_number",
        ),
        await explain(
          "select * from quatilo.facts where flow_run = 'flow-run-7' order by order_number",
        ),
      ];
    });
    expect(plans[0]).toContain("facts_artifact_idx");
    expect(plans[1]).toContain("facts_actor_idx");
    expect(plans[2]).toContain("facts_flow_run_idx");
  });
});
