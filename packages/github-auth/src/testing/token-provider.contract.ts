import { describe, expect, test } from "bun:test";
import type { TokenProvider } from "../ports.ts";

export function tokenProviderContract(
  create: () => Promise<{
    provider: TokenProvider;
    expire: () => void;
    fail: () => void;
    count: () => number;
  }>,
) {
  describe("token provider", () => {
    test("reuses a token and renews before its safety window", async () => {
      const h = await create();
      const first = await h.provider.get();
      expect(first).toEqual({ token: "token-1" });
      expect(await h.provider.get()).toEqual(first);
      h.expire();
      expect(await h.provider.get()).toEqual({ token: "token-2" });
      expect(h.count()).toBe(2);
    });

    test("coalesces concurrent refresh and does not cache failures", async () => {
      const h = await create();
      const answers = await Promise.all([h.provider.get(), h.provider.get()]);
      expect(answers).toEqual([{ token: "token-1" }, { token: "token-1" }]);
      expect(h.count()).toBe(1);
      h.expire();
      h.fail();
      expect(await h.provider.get()).toEqual({
        failed: "GitHub App authentication failed",
      });
      expect(await h.provider.get()).toEqual({ token: "token-3" });
    });

    test("invalidating a rejected token refreshes on the next operation", async () => {
      const h = await create();
      expect(await h.provider.get()).toEqual({ token: "token-1" });
      h.provider.invalidate();
      expect(await h.provider.get()).toEqual({ token: "token-2" });
    });
  });
}
