// A clock a test sets and moves.
import type { Clock } from "../ports.ts";

export type FakeClock = Readonly<{
  clock: Clock;
  advance: (ms: number) => void;
}>;

export function createFakeClock(start = "2026-12-08T12:00:00.000Z"): FakeClock {
  let now = Date.parse(start);
  return {
    clock: { now: () => new Date(now).toISOString() },
    advance(ms) {
      now += ms;
    },
  };
}
