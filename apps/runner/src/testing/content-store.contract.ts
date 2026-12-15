// The contract every ContentStore passes: the folder store and the fake
// (FR-034, CI-007).
import { describe, expect, test } from "bun:test";
import type { ContentStore } from "../ports.ts";

export type ContentStoreHarness = Readonly<{
  store: ContentStore;
  /** The same store, with every write stopped after its content and before its rename. */
  interrupted: ContentStore;
  /** Puts bytes under a hash's name as they are, as a damaged disk would. */
  plant: (hash: string, bytes: Uint8Array) => Promise<void>;
  /** Every name in the store's folder of sha256 content, temporary files included. */
  names: () => Promise<readonly string[]>;
}>;

const text = (value: string) => new TextEncoder().encode(value);

const hashOf = (bytes: Uint8Array): string =>
  `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;

export function contentStoreSuite(
  name: string,
  setup: () => Promise<ContentStoreHarness>,
) {
  describe(`content store contract: ${name}`, () => {
    test("written content reads back under its hash", async () => {
      const h = await setup();
      const bytes = text("# Spec\n\nFirst version.\n");
      const written = await h.store.write(bytes);
      expect(written).toEqual({ kind: "written", hash: hashOf(bytes) });
      const read = await h.store.read(hashOf(bytes));
      expect(read.kind).toBe("found");
      if (read.kind === "found") expect([...read.bytes]).toEqual([...bytes]);
    });

    test("empty content is stored like any other", async () => {
      const h = await setup();
      const empty = new Uint8Array();
      expect(await h.store.write(empty)).toEqual({
        kind: "written",
        hash: hashOf(empty),
      });
      expect((await h.store.read(hashOf(empty))).kind).toBe("found");
    });

    test("writing the same content twice keeps one file", async () => {
      const h = await setup();
      const bytes = text("same content");
      await h.store.write(bytes);
      expect(await h.store.write(bytes)).toEqual({
        kind: "written",
        hash: hashOf(bytes),
      });
      expect(await h.names()).toEqual([hashOf(bytes).slice("sha256:".length)]);
    });

    test("a hash never written is missing", async () => {
      const h = await setup();
      expect(await h.store.read(hashOf(text("never written")))).toEqual({
        kind: "missing",
      });
    });

    test("a file whose content differs from its name is a mismatch", async () => {
      const h = await setup();
      const hash = hashOf(text("what the name promises"));
      await h.plant(hash, text("something else"));
      expect(await h.store.read(hash)).toEqual({ kind: "mismatch" });
    });

    test("a write interrupted before its rename leaves nothing under the name", async () => {
      const h = await setup();
      const bytes = text("interrupted content");
      const written = await h.interrupted.write(bytes);
      expect(written.kind).toBe("failed");
      expect(await h.store.read(hashOf(bytes))).toEqual({ kind: "missing" });
      expect(await h.names()).not.toContain(
        hashOf(bytes).slice("sha256:".length),
      );
    });
  });
}
