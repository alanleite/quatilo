// A clock that moves only when a test or a sleep moves it: a sleep moves the
// time forward by what it asked and ends, unless a cancel came first.
import type { Instant } from "../domain/observed.ts";
import type { Clock } from "../ports.ts";

export type FakeClock = Readonly<{
  clock: Clock;
  /** Moves time forward. */
  advance: (ms: number) => void;
  /** The durations asked for, in order. */
  requested: () => readonly number[];
}>;

const start = Date.UTC(2026, 11, 5, 12, 0, 0);

export function createFakeClock(startMs = start): FakeClock {
  let now = startMs;
  const asked: number[] = [];
  const instant = (): Instant => ({
    iso: new Date(now).toISOString(),
    epochMs: now,
  });
  return {
    clock: {
      now: instant,
      sleep: async (ms, cancel) => {
        asked.push(ms);
        if (cancel.aborted) return;
        // Let a cancel raised right after the call, and any work already
        // under way in memory, end first: a sleep raced against a fake that
        // answers at once never moves the time.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (cancel.aborted) return;
        now += Math.max(0, ms);
      },
    },
    advance: (ms) => {
      now += Math.max(0, ms);
    },
    requested: () => [...asked],
  };
}
