// The contract every clock passes: the system clock and the fake clock.
import { describe, expect, test } from "bun:test";
import type { Clock } from "../ports.ts";

export function clockSuite(name: string, setup: () => Clock) {
  describe(`clock contract: ${name}`, () => {
    test("now is an ISO time matching its milliseconds", () => {
      const now = setup().now();
      expect(now.iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(Date.parse(now.iso)).toBe(now.epochMs);
    });

    test("now never goes back", async () => {
      const clock = setup();
      const cancel = new AbortController().signal;
      const seen = [clock.now().epochMs];
      for (const ms of [0, 1, 5, 0, 10]) {
        await clock.sleep(ms, cancel);
        seen.push(clock.now().epochMs);
      }
      expect(seen).toEqual(seen.toSorted((a, b) => a - b));
    });

    test("a sleep waits at least the time asked", async () => {
      const clock = setup();
      const before = clock.now().epochMs;
      await clock.sleep(50, new AbortController().signal);
      expect(clock.now().epochMs - before).toBeGreaterThanOrEqual(50);
    });

    test("a cancel ends a sleep at once", async () => {
      const clock = setup();
      const cancel = new AbortController();
      const before = clock.now().epochMs;
      const sleep = clock.sleep(60_000, cancel.signal);
      cancel.abort();
      await sleep;
      expect(clock.now().epochMs - before).toBeLessThan(60_000);
    });

    test("a sleep with a cancel already given ends at once", async () => {
      const clock = setup();
      const cancel = new AbortController();
      cancel.abort();
      const before = clock.now().epochMs;
      await clock.sleep(60_000, cancel.signal);
      expect(clock.now().epochMs - before).toBeLessThan(60_000);
    });
  });
}
