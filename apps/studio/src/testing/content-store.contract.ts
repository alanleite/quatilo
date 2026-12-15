// The contract every ContentStore passes: read-only content by hash.
import { describe, expect, test } from "bun:test";
import type { ContentStore } from "../ports.ts";

export type ContentStoreHarness = Readonly<{
  store: ContentStore;
  /** Stores content as the Runner would, and answers its hash. */
  put: (text: string) => Promise<string>;
}>;

export function contentStoreContract(
  name: string,
  setup: () => Promise<ContentStoreHarness>,
) {
  describe(`ContentStore contract: ${name}`, () => {
    test("stored content reads back, and an absent hash is missing", async () => {
      const h = await setup();
      const hash = await h.put('{"fields":[]}');
      expect(h.store.hash(new TextEncoder().encode('{"fields":[]}'))).toBe(
        hash,
      );
      const read = await h.store.read(hash);
      expect(read.kind).toBe("found");
      if (read.kind === "found")
        expect(new TextDecoder().decode(read.bytes)).toBe('{"fields":[]}');
      const absent = `sha256:${"0".repeat(64)}`;
      expect(await h.store.read(absent)).toEqual({ kind: "missing" });
      expect(await h.store.missing([hash, absent])).toEqual([absent]);
    });
  });
}
