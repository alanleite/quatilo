import { recreateDatabase } from "../../../../scripts/integration/test-reset.ts";
// Standard output through the same contract suite as the fake run events:
// each case runs the adapter in its own process and reads its output.

import { afterAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import { postgresFactStore, type WrittenFact } from "@quatilo/fact-log";
import { allFacts, versionApproved } from "@quatilo/fact-log/testing";
import postgres from "postgres";
import { databaseUrl } from "../../../../scripts/database.ts";
import { createPostgresRunEvents } from "../../src/adapters/postgres-run-events.ts";
import { runEvent } from "../../src/domain/events.ts";
import { runEventsSuite } from "../../src/testing/run-events.contract.ts";

// The adapter under test, run in the child process.
import "../../src/adapters/stdout-run-events.ts";

const child = resolve(import.meta.dir, "run-events-child.ts");

runEventsSuite("stdout", () => ({
  emitAll: async (events, concurrent) => {
    const proc = Bun.spawn(["bun", child], {
      stdin: new TextEncoder().encode(JSON.stringify({ events, concurrent })),
      stdout: "pipe",
      stderr: "inherit",
    });
    const text = await new Response(proc.stdout).text();
    if ((await proc.exited) !== 0) throw new Error("the child process failed");
    return text === "" ? [] : text.replace(/\n$/, "").split("\n");
  },
}));

// The PostgreSQL run events (spec 005, FR-018): the same suite, reading the
// facts back in order as event lines.
const sql = postgres(databaseUrl(), { max: 4, onnotice: () => {} });
afterAll(async () => {
  await sql.end({ timeout: 5 });
});
const item = {
  id: "6f1c2a7e-8d34-4b51-9a0e-2c7d9e1f4b38",
  flowRun: "flow-run-7",
};
const silent = { emit: async () => {} };

runEventsSuite("PostgreSQL facts", () => ({
  emitAll: async (events, concurrent) => {
    await recreateDatabase(sql);
    const reports: string[] = [];
    const events$ = createPostgresRunEvents({
      recorder: "runner-a",
      facts: postgresFactStore(sql),
      item,
      echo: silent,
      report: (m) => {
        reports.push(m);
      },
    });
    if (concurrent) await Promise.all(events.map((e) => events$.emit(e)));
    else for (const e of events) await events$.emit(e);
    expect(reports).toEqual([]);
    const rows = (await allFacts(postgresFactStore(sql))).map((fact) => ({
      id: fact.id as string,
      type: fact.type as string,
      time: new Date(fact.time as string),
      payload: fact.payload as Record<string, unknown>,
      producer: fact.producer as string,
      actor_id: (fact.actor as { id: string }).id,
      caused_by: fact.causedBy as string,
    }));
    for (const row of rows) {
      expect(row.producer).toBe("runner");
      expect(row.actor_id).toBe("runner/runner-a");
      expect(row.caused_by).toBe(item.id);
    }
    return rows.map((row) =>
      JSON.stringify({
        id: row.id,
        time: row.time.toISOString(),
        runId: row.payload.runId,
        attempt: row.payload.attempt,
        type: row.type,
        ...Object.fromEntries(
          Object.entries(row.payload).filter(
            ([k]) => k !== "runId" && k !== "attempt",
          ),
        ),
      }),
    );
  },
}));

test("a fact that cannot be written is reported and never holds the run back (FR-018)", async () => {
  await recreateDatabase(sql);
  const reports: string[] = [];
  const echoed: unknown[] = [];
  const blocked = createPostgresRunEvents({
    recorder: "runner-a",
    facts: postgresFactStore(sql),
    item,
    echo: { emit: async (e) => void echoed.push(e) },
    report: (m) => {
      reports.push(m);
    },
    timeoutMs: 300,
  });
  // Another transaction holds the fact write lock, so the insert waits.
  let release!: () => void;
  const held = new Promise<void>((r) => {
    release = r;
  });
  let locked!: () => void;
  const lockedNow = new Promise<void>((r) => {
    locked = r;
  });
  const holder = sql.begin(async (tx) => {
    await postgresFactStore(sql).append(tx, [
      versionApproved() as unknown as WrittenFact,
    ]);
    locked();
    await held;
  });
  await lockedNow;
  // Several events while the lock stays held: each write is ended by
  // PostgreSQL after the timeout, and its connection goes back to the pool.
  const started = Date.now();
  for (let i = 1; i <= 6; i++)
    await blocked.emit(
      runEvent(
        {
          id: `00000000-0000-4000-8000-00000000001${i}`,
          time: "2026-12-07T12:00:00.000Z",
          run: { runId: item.id, attempt: 1 },
        },
        { type: "run.validated" },
      ),
    );
  expect(Date.now() - started).toBeLessThan(6 * 1500);
  expect(echoed).toHaveLength(6);
  // Each write ends by the wall-clock bound or by PostgreSQL's own timeout.
  expect(
    reports.filter(
      (r) => r.includes("was not written") || r.includes("took longer"),
    ),
  ).toHaveLength(6);
  // The pool still serves other work while the lock is held.
  expect([...(await sql`select 1 as one`)]).toEqual([{ one: 1 }]);
  // PostgreSQL ends every waiting write itself, so none is left on the lock.
  const lockWaiters = async () =>
    (
      await sql<{ n: number }[]>`select count(*)::int as n from pg_stat_activity
        where wait_event_type = 'Lock' and datname = current_database()`
    )[0]?.n;
  const deadline = Date.now() + 3000;
  while ((await lockWaiters()) !== 0 && Date.now() < deadline)
    await Bun.sleep(50);
  expect(await lockWaiters()).toBe(0);
  release();
  await holder;
  const refused = createPostgresRunEvents({
    recorder: "runner-a",
    facts: postgresFactStore(sql),
    item: { ...item, flowRun: "" },
    echo: silent,
    report: (m) => {
      reports.push(m);
    },
  });
  await refused.emit(
    runEvent(
      {
        id: "00000000-0000-4000-8000-000000000002",
        time: "2026-12-07T12:00:00.000Z",
        run: { runId: item.id, attempt: 1 },
      },
      { type: "run.validated" },
    ),
  );
  expect(reports.join()).toContain("was refused");
});

test("a fact write that never ends is bounded by timeoutMs, reported, and never holds back the next events (FR-018, FR-023; T064)", async () => {
  const reports: string[] = [];
  const echoed: unknown[] = [];
  const real = postgresFactStore(sql);
  const stalled = createPostgresRunEvents({
    // A stalled connection: the transaction never settles.
    facts: { ...real, transaction: () => new Promise<never>(() => {}) },
    item,
    recorder: "runner-a",
    echo: { emit: async (e) => void echoed.push(e) },
    report: (m) => {
      reports.push(m);
    },
    timeoutMs: 200,
  });
  const started = Date.now();
  for (let i = 1; i <= 3; i++)
    await stalled.emit(
      runEvent(
        {
          id: `00000000-0000-4000-8000-00000000002${i}`,
          time: "2026-12-07T12:00:00.000Z",
          run: { runId: item.id, attempt: 1 },
        },
        { type: "run.validated" },
      ),
    );
  expect(Date.now() - started).toBeLessThan(3 * 200 + 1000);
  expect(echoed).toHaveLength(3);
  expect(
    reports.filter((r) => r.includes("took longer than 200 ms")),
  ).toHaveLength(3);
});

test("a timed-out informational write may commit later", async () => {
  await recreateDatabase(sql);
  const real = postgresFactStore(sql);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const reports: string[] = [];
  const events = createPostgresRunEvents({
    facts: {
      ...real,
      transaction: async (fn) => {
        await held;
        try {
          return await real.transaction(fn);
        } finally {
          finish();
        }
      },
    },
    item,
    recorder: "test",
    echo: silent,
    report: (message) => reports.push(message),
    timeoutMs: 20,
  });
  try {
    await events.emit(
      runEvent(
        {
          id: crypto.randomUUID(),
          time: new Date().toISOString(),
          run: { runId: item.id, attempt: 1 },
        },
        {
          type: "run.pull-request-ready",
          service: "api",
          number: 12,
          url: "https://example.com",
          opened: true,
        },
      ),
    );
    expect(reports.join()).toContain("took longer");
  } finally {
    release();
  }
  await finished;
  const rows = await real.transaction(async (tx) => ({
    commit: false,
    result: await real.ofFlowRun(tx, item.flowRun),
  }));
  expect(rows).toMatchObject([{ type: "run.pull-request-ready" }]);
});
