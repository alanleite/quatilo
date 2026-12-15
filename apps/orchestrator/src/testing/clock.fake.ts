// A clock a test moves by hand.
import type { Clock } from "../ports.ts";

export type FakeClock = Clock & Readonly<{ advance: (ms: number) => void }>;

export function createFakeClock(start = "2026-12-08T12:00:00.000Z"): FakeClock {
  let at = Date.parse(start);
  return {
    now: () => new Date(at).toISOString(),
    advance: (ms) => {
      at += ms;
    },
  };
}
