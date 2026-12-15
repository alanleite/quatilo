// The write lock (US1-3, SC-003, CI-001). The test waits for one of two
// definite states, B waiting on the advisory lock or B's write returning, so
// its result never depends on timing. Without the lock B returns while A is
// open, and a reader sees fact n+1 while fact n can still appear.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { TransactionSql } from "postgres";
import { postgresFactStore } from "../../src/adapters/postgres-store.ts";
import type { WrittenFact } from "../../src/domain/write.ts";
import { versionApproved } from "../../src/testing/fixtures.ts";
import { freshDatabase, listFacts, type Pool, waitUntil } from "./setup.ts";

let sql: Pool;

beforeAll(async () => {
  sql = await freshDatabase();
});

afterAll(async () => {
  await sql?.end({ timeout: 5 });
});

interface Writer {
  id: string;
  pid: Promise<number>;
  written: Promise<number>;
  finish(commit: boolean): Promise<void>;
}

/** A writer that writes one fact and keeps its transaction open until `finish`. */
function startWriter(): Writer {
  const event = versionApproved();
  let setPid!: (pid: number) => void;
  let setWritten!: (order: number) => void;
  let decide!: (commit: boolean) => void;
  const pid = new Promise<number>((resolve) => {
    setPid = resolve;
  });
  const written = new Promise<number>((resolve) => {
    setWritten = resolve;
  });
  const decision = new Promise<boolean>((resolve) => {
    decide = resolve;
  });
  const done = sql
    .begin(async (tx: TransactionSql) => {
      const [row] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
      setPid(row?.pid ?? -1);
      const result = await postgresFactStore(sql).append(tx, [
        event as unknown as WrittenFact,
      ]);
      setWritten(result.ok ? (result.appended[0]?.order ?? -1) : -1);
      if (!(await decision)) throw new Error("roll back");
    })
    .catch((error: Error) => {
      if (error.message !== "roll back") throw error;
    });
  return {
    id: event.id as string,
    pid,
    written,
    async finish(commit) {
      decide(commit);
      await done;
    },
  };
}

/** Waits until B is blocked on the advisory lock, or its write has returned. */
async function blockedOrWritten(b: Writer): Promise<"blocked" | "written"> {
  const pid = await b.pid;
  let returned = false;
  void b.written.then(() => {
    returned = true;
  });
  let state: "blocked" | "written" | undefined;
  await waitUntil(
    async () => {
      if (returned) state = "written";
      else {
        const [row] = await sql<
          { wait_event_type: string | null; wait_event: string | null }[]
        >`select wait_event_type, wait_event from pg_stat_activity where pid = ${pid}`;
        if (row?.wait_event_type === "Lock" && row.wait_event === "advisory")
          state = "blocked";
      }
      return state !== undefined;
    },
    10_000,
    "writer B to block or return",
  );
  return state as "blocked" | "written";
}

describe("facts become visible in the order of their numbers", () => {
  test("B waits for A's lock and gets a higher number after A commits", async () => {
    const a = startWriter();
    const aOrder = await a.written;
    const b = startWriter();
    const state = await blockedOrWritten(b);
    if (state === "written") {
      // No lock: B's fact n+1 becomes visible while A's fact n is still
      // open, the state the lock forbids, so the test fails here.
      await b.finish(true);
      const visible = (await listFacts(sql)).map((fact) => fact.id);
      await a.finish(true);
      expect({
        bVisible: visible.includes(b.id),
        aVisible: visible.includes(a.id),
      }).not.toEqual({ bVisible: true, aVisible: false });
      expect(state as string).toBe("blocked");
      return;
    }
    expect(state).toBe("blocked");
    expect((await listFacts(sql)).map((fact) => fact.id)).not.toContain(a.id);
    await a.finish(true);
    const bOrder = await b.written;
    await b.finish(true);
    expect(bOrder).toBeGreaterThan(aOrder);
    const visible = (await listFacts(sql)).map((fact) => fact.id);
    expect(visible).toContain(a.id);
    expect(visible).toContain(b.id);
  });

  test("when A rolls back, B goes on with a higher number", async () => {
    const a = startWriter();
    const aOrder = await a.written;
    const b = startWriter();
    const state = await blockedOrWritten(b);
    if (state === "written") {
      await b.finish(true);
      await a.finish(false);
      expect(state as string).toBe("blocked");
      return;
    }
    await a.finish(false);
    const bOrder = await b.written;
    await b.finish(true);
    expect(bOrder).toBeGreaterThan(aOrder);
    const visible = (await listFacts(sql)).map((fact) => fact.id);
    expect(visible).not.toContain(a.id);
    expect(visible).toContain(b.id);
  });
});
