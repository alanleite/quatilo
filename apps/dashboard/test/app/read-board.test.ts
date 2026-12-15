import { describe, expect, test } from "bun:test";
import { nextBoard, readBoard, readContent } from "../../src/app/read-board.ts";
import type { DevDatabase } from "../../src/ports.ts";
import { createFakeDevDatabase } from "../../src/testing/dev-database.fake.ts";
import { hashes, ids, standardSeed } from "../../src/testing/seed.ts";

const filter = { type: null, producer: null, limit: 300 };

describe("readBoard", () => {
  test("shows facts by run, the queue with leases, the timeline, contents and readers", async () => {
    const db = createFakeDevDatabase(standardSeed);
    const board = await readBoard({ db })(filter);
    if (
      !board.facts.ok ||
      !board.queue.ok ||
      !board.contents.ok ||
      !board.readers.ok ||
      !board.timeline.ok
    )
      throw new Error("expected every part");
    expect(
      board.facts.data.runs.map((run) => [run.causedBy, run.count]),
    ).toEqual([
      [null, 1],
      [ids.itemA, 4],
    ]);
    const [itemB, itemA] = board.queue.data.items;
    expect(itemB?.lease).toEqual({ status: "active", secondsLeft: 300 });
    expect(itemB?.attempts.map((a) => a.ending)).toEqual(["failed", null]);
    expect(itemA?.attempts).toHaveLength(1);
    expect(
      board.timeline.data.runs.map((run) => [run.name, run.state, run.place]),
    ).toEqual([
      ["Write spec 1", "completed", "2"],
      ["Session run 1", "retried", null],
      ["Session run 1", "running", null],
    ]);
    expect(board.timeline.data.links).toEqual([
      { from: `${ids.itemB}#1`, to: `${ids.itemB}#2`, crossGroup: false },
    ]);
    expect(board.contents.data.total).toBe(3);
    expect(board.readers.data.map((r) => r.behind)).toEqual(["3", "5"]);
  });

  test("a missing table fails only its part", async () => {
    const db = createFakeDevDatabase(standardSeed, { missing: ["workItems"] });
    const board = await readBoard({ db })(filter);
    expect(board.db.ok).toBe(true);
    expect(board.facts.ok).toBe(true);
    expect(board.queue.ok ? null : board.queue.problem.kind).toBe(
      "missing-table",
    );
    expect(board.contents.ok && board.contents.data.citations?.kind).toBe(
      "missing-table",
    );
  });

  test("a database that is down fails every part and asks nothing more", async () => {
    const asked: string[] = [];
    const down = createFakeDevDatabase(standardSeed, { unreachable: true });
    const db: DevDatabase = {
      ...down,
      facts: (f) => {
        asked.push("facts");
        return down.facts(f);
      },
    };
    const board = await readBoard({ db })(filter);
    for (const part of [
      board.db,
      board.facts,
      board.queue,
      board.contents,
      board.readers,
    ])
      expect(part.ok ? null : part.problem.kind).toBe("unreachable");
    expect(asked).toEqual([]);
  });

  test("masks secrets the database holds", async () => {
    const seed = {
      ...standardSeed,
      facts: [
        { ...standardSeed.facts[0], payload: { apiKey: "or-123456" } },
      ] as never,
    };
    const board = await readBoard({ db: createFakeDevDatabase(seed) })(filter);
    expect(board.facts.ok && board.facts.data.rows[0]?.payload).toEqual({
      apiKey: "•••",
    });
  });
});

describe("readContent", () => {
  test("reads a text content by its citing path, and a binary by size", async () => {
    const read = readContent({ db: createFakeDevDatabase(standardSeed) });
    expect(await read(hashes.spec, "spec.md")).toEqual({
      ok: true,
      data: {
        kind: "text",
        size: 7,
        format: "markdown",
        truncated: false,
        text: "# Spec\n",
      },
    });
    expect(await read(hashes.binary, null)).toEqual({
      ok: true,
      data: { kind: "binary", size: 4 },
    });
    expect(await read(hashes.unknown, null)).toEqual({
      ok: true,
      data: { kind: "missing" },
    });
  });

  test("refuses a malformed hash without asking the database", async () => {
    const db = createFakeDevDatabase(standardSeed, { unreachable: true });
    const read = await readContent({ db })("sha256:nope", null);
    expect(read.ok ? null : read.problem.kind).toBe("error");
  });

  test("a missing contents table is a problem, not a crash", async () => {
    const db = createFakeDevDatabase(standardSeed, { missing: ["contents"] });
    const read = await readContent({ db })(hashes.spec, null);
    expect(read.ok ? null : read.problem.kind).toBe("missing-table");
  });
});

describe("nextBoard", () => {
  test("reads the board on the first call and again only after a change", async () => {
    const reads: string[] = [];
    const counting = (seed: typeof standardSeed): DevDatabase => {
      const fake = createFakeDevDatabase(seed);
      return {
        ...fake,
        status: () => {
          reads.push("board");
          return fake.status();
        },
      };
    };
    const first = await nextBoard({ db: counting(standardSeed) })(filter, null);
    expect(first.board?.facts.ok).toBe(true);
    const same = await nextBoard({ db: counting(standardSeed) })(
      filter,
      first.stamp,
    );
    expect(same).toEqual({ stamp: first.stamp, board: null });
    const grown = { ...standardSeed, facts: standardSeed.facts.slice(0, 3) };
    const changed = await nextBoard({ db: counting(grown) })(
      filter,
      first.stamp,
    );
    expect(changed.stamp).not.toBe(first.stamp);
    expect(changed.board?.facts.ok && changed.board.facts.data.total).toBe(3);
    expect(reads).toEqual(["board", "board"]);
  });

  test("a database that goes down is a change, shown as a board", async () => {
    const up = await nextBoard({ db: createFakeDevDatabase(standardSeed) })(
      filter,
      null,
    );
    const down = await nextBoard({
      db: createFakeDevDatabase(standardSeed, { unreachable: true }),
    })(filter, up.stamp);
    expect(down.board?.db.ok).toBe(false);
  });
});
