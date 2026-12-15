import { describe, expect, test } from "bun:test";
import type { AlertDigest } from "../ports.ts";

export function alertDigestContract(name: string, digest: AlertDigest) {
  describe(`AlertDigest contract: ${name}`, () => {
    test("hashes the encoded message deterministically", () => {
      expect(digest.digest("first")).toBe(
        "de5f2cbf4c10a0d146f2a671aac363e8640fefc469ad42ac25364f19e4bc194f",
      );
      expect(digest.digest("different")).not.toBe(digest.digest("first"));
    });
  });
}
