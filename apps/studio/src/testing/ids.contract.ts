// The contract every Ids passes: new UUIDs and tokens, never repeated.
import { describe, expect, test } from "bun:test";
import type { Ids } from "../ports.ts";

export function idsContract(name: string, setup: () => Promise<Ids>) {
  describe(`Ids contract: ${name}`, () => {
    test("ids are UUIDs and tokens 64 hexadecimal characters, each new", async () => {
      const ids = await setup();
      const many = Array.from({ length: 50 }, () => ids.next());
      const tokens = Array.from({ length: 50 }, () => ids.token());
      for (const id of many)
        expect(id).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        );
      for (const token of tokens) expect(token).toMatch(/^[0-9a-f]{64}$/);
      expect(new Set(many).size).toBe(50);
      expect(new Set(tokens).size).toBe(50);
    });
  });
}
