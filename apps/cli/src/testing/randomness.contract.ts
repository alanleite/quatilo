// The contract every Randomness passes.
import { describe, expect, test } from "bun:test";
import type { Randomness } from "../ports.ts";

export function randomnessContract(
  name: string,
  setup: () => Promise<Randomness>,
) {
  describe(`Randomness contract: ${name}`, () => {
    test("ids of 12 and secrets of 32 hexadecimal characters, each new", async () => {
      const r = await setup();
      const ids = Array.from({ length: 20 }, () => r.id());
      const secrets = Array.from({ length: 20 }, () => r.secret());
      for (const id of ids) expect(id).toMatch(/^[0-9a-f]{12}$/);
      for (const s of secrets) expect(s).toMatch(/^[0-9a-f]{32}$/);
      expect(new Set(ids).size).toBe(20);
      expect(new Set(secrets).size).toBe(20);
    });
  });
}
