// The contract every clock passes: the system clock and the fake clock.
import { describe, expect, test } from "bun:test";
import type { Clock } from "../ports.ts";

export type ClockHarness = Readonly<{
  clock: Clock;
  /** Lets `ms` pass for this clock. */
  elapse: (ms: number) => Promise<void>;
}>;

export function clockSuite(name: string, setup: () => ClockHarness) {
  describe(`clock contract: ${name}`, () => {
    test("a sleep ends after its time, not before", async () => {
      const { clock, elapse } = setup();
      let done = false;
      const sleep = clock.sleep(50, new AbortController().signal).then(() => {
        done = true;
      });
      await Bun.sleep(0);
      expect(done).toBe(false);
      await elapse(50);
      await sleep;
      expect(done).toBe(true);
    });

    test("aborting ends a sleep at once", async () => {
      const { clock } = setup();
      const cancel = new AbortController();
      const sleep = clock.sleep(60_000, cancel.signal);
      cancel.abort();
      await sleep;
    });

    test("an already aborted signal ends the sleep at once", async () => {
      const { clock } = setup();
      const cancel = new AbortController();
      cancel.abort();
      await clock.sleep(60_000, cancel.signal);
    });
  });
}
