import { describe, expect, test } from "bun:test";
import { followBoard } from "../../src/app/follow-board.ts";
import { heartbeatMs } from "../../src/domain/live.ts";
import type { DevDatabase } from "../../src/ports.ts";
import { createFakeDevDatabase } from "../../src/testing/dev-database.fake.ts";
import { standardSeed } from "../../src/testing/seed.ts";

const filter = { type: null, producer: null, limit: 50 };

/** A database whose stamp the test changes, and a clock the test moves. */
function rig() {
  const base = createFakeDevDatabase(standardSeed);
  let stamp = "s1";
  let clock = 0;
  const db: DevDatabase = { ...base, stamp: async () => stamp };
  return {
    db,
    change: (next: string) => {
      stamp = next;
    },
    now: () => clock,
    sleep: async (ms: number) => {
      clock += ms;
    },
  };
}

const kinds = (frames: readonly string[]) =>
  frames.map(
    (frame) =>
      frame.match(/^event: (\w+)/m)?.[1] ??
      (frame.startsWith("retry")
        ? "retry"
        : frame.startsWith(":")
          ? "comment"
          : "?"),
  );

describe("followBoard", () => {
  test("sends the board first, then a heartbeat event the browser can see every heartbeat while nothing changes", async () => {
    const r = rig();
    const frames: string[] = [];
    let polls = 0;
    for await (const frame of followBoard(r)(filter, {
      open: () => polls++ < 40,
    }))
      frames.push(frame);
    expect(kinds(frames).slice(0, 2)).toEqual(["retry", "board"]);
    expect(kinds(frames)).not.toContain("comment");
    const beats = frames.filter((frame) =>
      frame.startsWith("event: heartbeat"),
    );
    expect(beats.length).toBeGreaterThanOrEqual(
      Math.floor((40 * 500) / heartbeatMs) - 1,
    );
    expect(beats[0]).toMatch(/^event: heartbeat\ndata: \S+\n\n$/);
  });

  test("sends a board after every change", async () => {
    const r = rig();
    const frames: string[] = [];
    let polls = 0;
    for await (const frame of followBoard(r)(filter, {
      open: () => {
        polls++;
        if (polls === 3) r.change("s2");
        if (polls === 6) r.change("s3");
        return polls < 9;
      },
    }))
      frames.push(frame);
    expect(kinds(frames).filter((kind) => kind === "board")).toHaveLength(3);
  });

  test("while the reader is behind nothing piles up: when it pulls again it gets one board, the newest", async () => {
    const r = rig();
    let stamps = 0;
    const db: DevDatabase = {
      ...r.db,
      stamp: async () => {
        stamps++;
        return r.db.stamp();
      },
    };
    const frames = followBoard({ ...r, db })(filter, { open: () => true });
    const pull = async () => (await frames.next()).value as string;
    expect(await pull()).toStartWith("retry");
    expect(await pull()).toStartWith("event: board");
    const asked = stamps;
    r.change("s2");
    r.change("s3");
    expect(stamps).toBe(asked);
    const after = await pull();
    expect(after).toStartWith("event: board");
    expect(stamps).toBe(asked + 1);
    expect(await pull()).toStartWith("event: heartbeat");
    await frames.return(undefined);
  });

  test("a database that fails still sends a board with the problem, and heartbeats go on", async () => {
    const base = createFakeDevDatabase(standardSeed, { unreachable: true });
    let clock = 0;
    const frames: string[] = [];
    let polls = 0;
    for await (const frame of followBoard({
      db: base,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    })(filter, { open: () => polls++ < 30 }))
      frames.push(frame);
    const board = JSON.parse(frames[1]?.split("data: ")[1] ?? "{}");
    expect(board.db.ok).toBe(false);
    expect(kinds(frames)).toContain("heartbeat");
  });
});
