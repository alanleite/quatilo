// followUpdates on the fake with a fake clock (CI-004, SC-005), following the
// collection stream as the lists do (specs/070-studio-web-parity CI-002):
// reads again when the stream opens and on each change, and opens a new
// stream after silence or when the stream ends.
import { expect, test } from "bun:test";
import { followUpdates } from "../../src/adapters/page/follow.ts";
import { sleep } from "../../src/adapters/page/follow-hook.ts";
import type { UpdateEvent } from "../../src/domain/api.ts";
import type { Live } from "../../src/domain/live.ts";
import type { StudioApi } from "../../src/ports.ts";
import { createFakeStudioApi } from "../../src/testing/studio-api.fake.ts";

type Script = readonly (UpdateEvent | "hang" | "end")[];

/** An API whose streams play the given scripts, one per opening. */
function scripted(scripts: readonly Script[]) {
  let opened = 0;
  const api: StudioApi = {
    ...createFakeStudioApi(),
    listUpdates: (_token, signal) => ({
      async *[Symbol.asyncIterator]() {
        const script = scripts[opened] ?? ["hang"];
        opened += 1;
        for (const step of script) {
          if (step === "end") return;
          if (step === "hang") {
            await new Promise<void>((done) =>
              signal.addEventListener("abort", () => done()),
            );
            return;
          }
          yield step;
        }
      },
    }),
  };
  return { api, opened: () => opened };
}

function harness(
  scripts: readonly Script[],
  until: (state: { clock: number; reads: number; opened: number }) => boolean,
) {
  const s = scripted(scripts);
  let clock = 0;
  let reads = 0;
  const lives: Live[] = [];
  const abort = new AbortController();
  const run = followUpdates(
    {
      stream: (signal) => s.api.listUpdates("t", signal),
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
        await new Promise((done) => setTimeout(done, 0));
        if (until({ clock, reads, opened: s.opened() }) || clock > 600_000)
          abort.abort();
      },
      read: () => {
        reads += 1;
      },
      live: (live) => lives.push(live),
    },
    abort.signal,
  );
  return run.then(() => ({ clock, reads, opened: s.opened(), lives }));
}

test("it reads again when the stream opens and on each change, and stays live on keep-alives", async () => {
  const r = await harness(
    [["open", "alive", "changed", "alive", "changed", "hang"]],
    (s) => s.clock >= 10_000,
  );
  expect(r.reads).toBe(3);
  expect(r.opened).toBe(1);
  expect(r.lives.at(-1)?.phase).toBe("live");
});

test("after 45 s of silence it says so, opens a new stream and reads again (CI-004)", async () => {
  const r = await harness(
    [
      ["open", "hang"],
      ["open", "hang"],
    ],
    (s) => s.opened >= 2 && s.clock >= 50_000,
  );
  expect(r.opened).toBe(2);
  expect(r.reads).toBe(2);
  expect(r.lives.some((l) => l.phase === "stale")).toBe(true);
  expect(r.lives.at(-1)?.phase).toBe("live");
});

test("a stream that cannot open is tried again after growing waits, and read once it opens", async () => {
  const r = await harness(
    [["end"], ["end"], ["open", "hang"]],
    (s) => s.opened >= 3 && s.clock >= 10_000,
  );
  expect(r.opened).toBe(3);
  expect(r.reads).toBe(1);
  const lost = r.lives.filter((l) => l.phase === "lost");
  expect(lost.map((l) => (l.retryAt ?? 0) - l.since)).toEqual([1000, 2000]);
});

test("the collection is read when ready, on each change and again after it reconnects (CI-002)", async () => {
  const r = await harness(
    [
      ["open", "changed", "end"],
      ["open", "changed", "hang"],
    ],
    (s) => s.opened >= 2 && s.clock >= 5_000,
  );
  expect([r.opened, r.reads]).toEqual([2, 4]);
  expect(r.lives.some((l) => l.phase === "lost")).toBe(true);
  expect(r.lives.at(-1)?.phase).toBe("live");
});

test("a stream that ends after opening is opened again and read again", async () => {
  const r = await harness(
    [
      ["open", "end"],
      ["open", "hang"],
    ],
    (s) => s.opened >= 2 && s.clock >= 5_000,
  );
  expect([r.opened, r.reads]).toEqual([2, 2]);
  expect(r.lives.at(-1)?.phase).toBe("live");
});

test("the page's wait leaves no abort listener behind, and an abort ends it early", async () => {
  let listeners = 0;
  const signal = {
    aborted: false,
    addEventListener: () => {
      listeners += 1;
    },
    removeEventListener: () => {
      listeners -= 1;
    },
  } as unknown as AbortSignal;
  for (let i = 0; i < 5; i += 1) await sleep(1, signal);
  expect(listeners).toBe(0);
  const abort = new AbortController();
  const started = Date.now();
  const waiting = sleep(10_000, abort.signal);
  abort.abort();
  await waiting;
  expect(Date.now() - started).toBeLessThan(1000);
});
