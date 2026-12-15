// The contract every Clock passes: an ISO time that never goes back.
import { describe, expect, test } from "bun:test";
import type { Clock } from "../ports.ts";

export function clockContract(name: string, create: () => Clock) {
  describe(`Clock contract: ${name}`, () => {
    test("now is an ISO time that never goes back", () => {
      const clock = create();
      const a = clock.now();
      const b = clock.now();
      expect(new Date(a).toISOString()).toBe(a);
      expect(Date.parse(b)).toBeGreaterThanOrEqual(Date.parse(a));
    });
  });
}
