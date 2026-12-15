// The system clock against real timers, through the same contract suite as
// the fake clock.
import { systemClock } from "../../src/adapters/system-clock.ts";
import { clockSuite } from "../../src/testing/clock.contract.ts";

clockSuite("system clock", () => ({
  clock: systemClock,
  elapse: (ms) => Bun.sleep(ms + 30),
}));
