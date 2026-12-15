import { describe, expect, test } from "bun:test";
import type { ReleaseVerifier } from "../ports";

export function releaseVerifierContract(
  name: string,
  create: () => ReleaseVerifier,
) {
  describe(`ReleaseVerifier contract: ${name}`, () => {
    test("refuses missing publisher evidence", async () => {
      expect(
        await create().verify({
          artifact: new Uint8Array([1, 2, 3]),
          evidence: new Uint8Array(),
          repository: "example/repository",
          commit: "example",
          ref: "refs/heads/main",
        }),
      ).toBe("refused");
    });

    test("refuses a source ref that is neither main nor a version tag", async () => {
      expect(
        await create().verify({
          artifact: new Uint8Array([1, 2, 3]),
          evidence: new Uint8Array([4]),
          repository: "example/repository",
          commit: "a".repeat(40),
          ref: "refs/heads/feature",
        }),
      ).toBe("refused");
    });
  });
}
