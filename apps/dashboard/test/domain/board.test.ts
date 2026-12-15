import { describe, expect, test } from "bun:test";
import {
  buildBoard,
  factFilterOf,
  groupByRun,
  leaseOf,
} from "../../src/domain/board.ts";
import { problemOf } from "../../src/domain/problem.ts";
import { type FactRow, failed, ok } from "../../src/domain/rows.ts";

const now = "2026-12-07T10:00:00.000Z";

describe("leaseOf", () => {
  test("only a claimed item has a lease", () => {
    expect(leaseOf("waiting", null, now)).toEqual({
      status: "none",
      secondsLeft: null,
    });
    expect(leaseOf("completed", "2026-12-07T10:05:00.000Z", now).status).toBe(
      "none",
    );
  });

  test("judges the time left against the database's clock", () => {
    expect(leaseOf("claimed", "2026-12-07T10:05:00.000Z", now)).toEqual({
      status: "active",
      secondsLeft: 300,
    });
    expect(leaseOf("claimed", "2026-12-07T10:00:10.000Z", now)).toEqual({
      status: "ending",
      secondsLeft: 10,
    });
    expect(leaseOf("claimed", "2026-12-07T09:59:00.000Z", now)).toEqual({
      status: "expired",
      secondsLeft: -60,
    });
  });
});

const fact = (
  order: string,
  causedBy: string | null,
  time: string,
  type = "run.x",
): FactRow => ({
  order,
  id: `id-${order}`,
  type,
  version: 1,
  time,
  producer: "runner",
  actorKind: "component",
  actorId: "runner",
  artifact: null,
  artifactVersion: null,
  flowRun: null,
  causedBy,
  payload: {},
});

describe("groupByRun", () => {
  test("groups facts by caused_by, newest run first", () => {
    const runs = groupByRun([
      fact("4", "b", "2026-12-07T10:04:00.000Z", "run.finished"),
      fact("3", null, "2026-12-07T10:03:00.000Z"),
      fact("2", "a", "2026-12-07T10:02:00.000Z", "run.finished"),
      fact("1", "a", "2026-12-07T10:01:00.000Z", "run.validated"),
    ]);
    expect(runs.map((run) => [run.causedBy, run.count, run.lastType])).toEqual([
      ["b", 1, "run.finished"],
      [null, 1, "run.x"],
      ["a", 2, "run.finished"],
    ]);
    expect(runs[2]?.firstTime).toBe("2026-12-07T10:01:00.000Z");
  });

  test("no facts, no runs", () => {
    expect(groupByRun([])).toEqual([]);
  });
});

describe("buildBoard", () => {
  test("an unreachable database fails every part with its problem", () => {
    const down = problemOf(
      "ECONNREFUSED",
      "connect ECONNREFUSED 127.0.0.1:55432",
    );
    const board = buildBoard({
      status: failed(down),
      facts: failed(down),
      queue: failed(down),
      contents: failed(down),
      readers: failed(down),
    });
    expect(board.db).toEqual(failed(down));
    expect(board.facts).toEqual(failed(down));
    expect(board.queue).toEqual(failed(down));
    expect(down.kind).toBe("unreachable");
  });

  test("a failed part leaves the others, and readers show how far behind they are", () => {
    const missing = problemOf(
      "42P01",
      'relation "quatilo.work_items" does not exist',
    );
    const board = buildBoard({
      status: ok({ now, readOnly: true, version: "18" }),
      facts: ok({
        total: 1,
        lastOrder: "7",
        facets: [],
        rows: [fact("7", null, now)],
      }),
      queue: failed(missing),
      contents: ok({ total: 0, bytes: 0, rows: [], citations: null }),
      readers: ok([{ reader: "studio", lastOrder: "5" }]),
    });
    expect(board.queue).toEqual(failed(missing));
    expect(board.facts.ok && board.facts.data.runs).toHaveLength(1);
    expect(board.readers).toEqual(
      ok([{ reader: "studio", lastOrder: "5", behind: "2" }]),
    );
  });

  test("masks payloads and diagnostics, and counts expired leases", () => {
    const board = buildBoard({
      status: ok({ now, readOnly: true, version: "18" }),
      facts: ok({
        total: 1,
        lastOrder: "1",
        facets: [],
        rows: [{ ...fact("1", null, now), payload: { token: "abc12345" } }],
      }),
      queue: ok({
        states: [{ state: "claimed", count: 1 }],
        items: [
          {
            seq: "1",
            id: "item",
            type: "session.run",
            producer: "studio",
            actorId: "studio",
            artifact: null,
            flowRun: null,
            causedBy: null,
            payload: { env: { API_KEY: "k-123456" } },
            enqueuedAt: now,
            state: "claimed",
            attempt: 1,
            failedAttempts: 0,
            leaseEndsAt: "2026-12-07T09:00:00.000Z",
            flowOrdinal: 1,
          },
        ],
        attempts: [
          {
            itemId: "item",
            attempt: 1,
            claimedAt: now,
            leaseEndsAt: now,
            endedAt: null,
            ending: null,
            diagnostic: "401 with Bearer abcdefgh12345678",
            extra: { claimed_by: "runner-a", token: "secret-value" },
          },
        ],
        runFacts: failed(problemOf("42P01", "no facts")),
      }),
      contents: ok({ total: 0, bytes: 0, rows: [], citations: null }),
      readers: ok([]),
    });
    if (!board.facts.ok || !board.queue.ok) throw new Error("expected data");
    expect(board.facts.data.rows[0]?.payload).toEqual({ token: "•••" });
    const item = board.queue.data.items[0];
    expect(item?.payload).toEqual({ env: { API_KEY: "•••" } });
    expect(item?.attempts[0]?.diagnostic).toBe("401 with Bearer •••");
    expect(item?.lease.status).toBe("expired");
    expect(board.queue.data.expired).toBe(1);
    expect(board.queue.data.runFacts?.kind).toBe("missing-table");
    expect(item?.attempts[0]?.extra).toEqual({
      claimed_by: "runner-a",
      token: "•••",
    });
    if (!board.timeline.ok) throw new Error("expected a timeline");
    const [run] = board.timeline.data.runs;
    expect(run?.holder).toBe("runner-a");
    expect(run?.leaseExpired).toBe(true);
    expect(board.timeline.data.byRunner).toBe(true);
  });
});

describe("problemOf", () => {
  test("names schema changes, timeouts, refused writes and lost connections", () => {
    expect(problemOf("42P01", "x").kind).toBe("missing-table");
    expect(problemOf("42703", "x").kind).toBe("changed-column");
    expect(problemOf("3F000", "x").kind).toBe("missing-schema");
    expect(problemOf("57014", "x").kind).toBe("timeout");
    expect(problemOf("25006", "x").kind).toBe("read-only");
    expect(problemOf("CONNECTION_CLOSED", "x").kind).toBe("unreachable");
    expect(problemOf("08006", "x").kind).toBe("unreachable");
    expect(problemOf("22P02", "x").kind).toBe("error");
    expect(problemOf(null, "x").kind).toBe("error");
  });

  test("masks secrets in the message", () => {
    expect(
      problemOf("28P01", "postgresql://u:pw123@h/db").message,
    ).not.toContain("pw123");
  });
});

describe("factFilterOf", () => {
  test("blank means no filter and the limit is bounded", () => {
    expect(factFilterOf(" ", null, null)).toEqual({
      type: null,
      producer: null,
      limit: 300,
    });
    expect(factFilterOf("run.finished", "runner", "5000")).toEqual({
      type: "run.finished",
      producer: "runner",
      limit: 1000,
    });
    expect(factFilterOf(null, null, "0").limit).toBe(1);
    expect(factFilterOf(null, null, "abc").limit).toBe(300);
  });
});
