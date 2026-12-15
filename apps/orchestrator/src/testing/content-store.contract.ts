// The contract every ContentStore passes: the fake and PostgreSQL. Content
// the Runner stored reads back by hash; an unknown hash is missing.
import { describe, expect, test } from "bun:test";
import type { ContentStore } from "../ports.ts";

export type ContentHarness = Readonly<{
  content: ContentStore;
  /** Stores content as the Runner does, returning its hash. */
  put: (bytes: Uint8Array) => Promise<string>;
}>;

export function contentStoreContract(
  name: string,
  setup: () => Promise<ContentHarness>,
) {
  describe(`ContentStore contract: ${name}`, () => {
    test("stored content reads back by its hash", async () => {
      const h = await setup();
      const bytes = new TextEncoder().encode('{"outcome":"done"}');
      const hash = await h.put(bytes);
      const read = await h.content.read(hash);
      expect(read.kind).toBe("found");
      if (read.kind === "found")
        expect(new TextDecoder().decode(read.bytes)).toBe('{"outcome":"done"}');
    });

    test("an unknown hash is missing", async () => {
      const h = await setup();
      expect(await h.content.read(`sha256:${"e".repeat(64)}`)).toEqual({
        kind: "missing",
      });
    });
  });
}
