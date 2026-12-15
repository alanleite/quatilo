// The contract every source of ids passes: random UUIDs and the fake.
import { describe, expect, test } from "bun:test";
import type { Ids } from "../ports.ts";

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function idsSuite(name: string, setup: () => Ids) {
  describe(`ids contract: ${name}`, () => {
    test("each id is a lowercase UUID", () => {
      const ids = setup();
      for (let i = 0; i < 20; i += 1) expect(ids.next()).toMatch(uuid);
    });

    test("ids never repeat in a run", () => {
      const ids = setup();
      const seen = Array.from({ length: 5_000 }, () => ids.next());
      expect(new Set(seen).size).toBe(seen.length);
    });
  });
}
