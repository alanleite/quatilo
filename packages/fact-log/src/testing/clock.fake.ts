// A clock that moves only when a test advances it.
import type { Clock } from "../ports.ts";

export type FakeClock = Readonly<{
  clock: Clock;
  /** Moves time forward, ending every sleep that is due. */
  advance: (ms: number) => void;
  /** The durations asked for, in order. */
  requested: () => readonly number[];
  /** How many sleeps are still waiting. */
  sleeping: () => number;
}>;

export function createFakeClock(): FakeClock {
  let now = 0;
  const asked: number[] = [];
  const sleeps = new Set<{ due: number; done: () => void }>();
  return {
    clock: {
      sleep: (ms, cancel) =>
        new Promise<void>((resolve) => {
          asked.push(ms);
          if (cancel.aborted) return resolve();
          const entry = {
            due: now + ms,
            done: () => {
              sleeps.delete(entry);
              cancel.removeEventListener("abort", entry.done);
              resolve();
            },
          };
          sleeps.add(entry);
          cancel.addEventListener("abort", entry.done);
        }),
    },
    advance(ms) {
      now += ms;
      for (const entry of [...sleeps]) if (entry.due <= now) entry.done();
    },
    requested: () => [...asked],
    sleeping: () => sleeps.size,
  };
}
