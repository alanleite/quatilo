import { describe, expect, test } from "bun:test";
import type { ContentRead } from "../domain/content.ts";

export type TransactionalContentWriteHarness = Readonly<{
  write: (bytes: Uint8Array, commit: boolean) => Promise<string>;
  read: (hash: string) => Promise<ContentRead>;
}>;

export function transactionalContentWriteSuite(
  name: string,
  setup: () => Promise<TransactionalContentWriteHarness>,
) {
  describe(`transactional content write: ${name}`, () => {
    test("content commits or rolls back with its caller", async () => {
      const h = await setup();
      const bytes = new TextEncoder().encode("transactional");
      const hash = await h.write(bytes, false);
      expect(hash).toBe(
        `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`,
      );
      expect(await h.read(hash)).toEqual({ kind: "missing" });
      expect(await h.write(bytes, true)).toBe(hash);
      expect((await h.read(hash)).kind).toBe("found");
    });
  });
}
