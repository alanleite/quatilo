// The contract every Clock passes: an ISO time that does not go back.
import { describe, expect, test } from "bun:test";
import type { Clock } from "../ports.ts";

export function clockContract(name: string, setup: () => Promise<Clock>) {
  describe(`Clock contract: ${name}`, () => {
    test("now is an ISO time in UTC that does not go back", async () => {
      const clock = await setup();
      const first = clock.now();
      const second = clock.now();
      expect(first).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
      expect(Date.parse(second)).toBeGreaterThanOrEqual(Date.parse(first));
    });
  });
}
