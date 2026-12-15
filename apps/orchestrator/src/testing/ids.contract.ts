// The contract every Ids passes: distinct UUIDs.
import { describe, expect, test } from "bun:test";
import type { Ids } from "../ports.ts";

export function idsContract(name: string, create: () => Ids) {
  describe(`Ids contract: ${name}`, () => {
    test("each id is a distinct UUID", () => {
      const ids = create();
      const many = Array.from({ length: 50 }, () => ids.next());
      expect(new Set(many).size).toBe(50);
      for (const id of many)
        expect(id).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
        );
    });
  });
}
