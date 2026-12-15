// The contract every ContentStore passes: the fake
// (test/content-store.contract.test.ts) and the PostgreSQL adapter
// (test/integration/content-store.contract.test.ts).
import { describe, expect, test } from "bun:test";
import type { ContentStore } from "../ports.ts";

export type ContentStoreHarness = Readonly<{
  store: ContentStore;
  /** The same store, with every write stopped before it is kept. */
  interrupted: ContentStore;
  /** Puts bytes under a hash as they are, as a damaged store would. */
  plant: (hash: string, bytes: Uint8Array) => Promise<void>;
  /** Every stored hash, sorted. */
  hashes: () => Promise<readonly string[]>;
}>;

const text = (value: string) => new TextEncoder().encode(value);

const hashOf = (bytes: Uint8Array): string =>
  `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;

export function contentStoreSuite(
  name: string,
  setup: () => Promise<ContentStoreHarness>,
) {
  describe(`content store contract: ${name}`, () => {
    test("written content reads back under its hash, once", async () => {
      const h = await setup();
      const bytes = text("# Spec\n");
      expect(await h.store.write(bytes)).toEqual({
        kind: "written",
        hash: hashOf(bytes),
      });
      expect(await h.store.write(bytes)).toEqual({
        kind: "written",
        hash: hashOf(bytes),
      });
      const read = await h.store.read(hashOf(bytes));
      expect(read.kind).toBe("found");
      if (read.kind === "found") expect([...read.bytes]).toEqual([...bytes]);
      expect(await h.hashes()).toEqual([hashOf(bytes)]);
    });

    test("a hash never written, or malformed, is missing", async () => {
      const h = await setup();
      expect(await h.store.read(hashOf(text("never")))).toEqual({
        kind: "missing",
      });
      expect(await h.store.read("sha256:XYZ")).toEqual({ kind: "missing" });
    });

    test("content that does not match its hash is a mismatch", async () => {
      const h = await setup();
      const hash = hashOf(text("expected"));
      await h.plant(hash, text("something else"));
      expect(await h.store.read(hash)).toEqual({ kind: "mismatch" });
    });

    test("an interrupted write keeps nothing", async () => {
      const h = await setup();
      expect((await h.interrupted.write(text("lost"))).kind).toBe("failed");
      expect(await h.hashes()).toEqual([]);
    });

    test("missing lists the hashes not stored, in order", async () => {
      const h = await setup();
      const kept = text("kept");
      await h.store.write(kept);
      const absent = hashOf(text("absent"));
      expect(
        await h.store.missing([absent, hashOf(kept), "sha256:bad"]),
      ).toEqual([absent, "sha256:bad"]);
      expect(await h.store.missing([])).toEqual([]);
    });
  });
}
