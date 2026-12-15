import { describe, expect, test } from "bun:test";
import type { Installation } from "../ports";

export function installationContract(
  label: string,
  setup: () => Promise<{
    installation: Installation;
    previous: string;
    candidate: string;
    selected: () => Promise<string>;
  }>,
) {
  describe(`installation: ${label}`, () => {
    test("switches only after services stop and can restore the previous version", async () => {
      const h = await setup();
      const current = await h.installation.current();
      expect(current?.path).toBe(h.previous);
      expect(await h.installation.validate(h.candidate)).toEqual([]);
      expect(await h.installation.select(h.candidate)).toBe(false);
      expect(await h.selected()).toBe(h.previous);
      expect(
        await h.installation.stopRunner({
          force: false,
          rollback: false,
          fenceToken: "a".repeat(64),
        }),
      ).toBe("stopped");
      expect(await h.installation.stopServices()).toBe(true);
      expect(await h.installation.select(h.candidate)).toBe(true);
      expect(await h.selected()).toBe(h.candidate);
      expect(await h.installation.start()).toBe(true);
      expect(await h.installation.healthy()).toBe(true);
      expect(
        await h.installation.stopRunner({
          force: false,
          rollback: true,
          fenceToken: "a".repeat(64),
        }),
      ).toBe("stopped");
      expect(await h.installation.stopServices()).toBe(true);
      expect(await h.installation.select(h.previous)).toBe(true);
      expect(await h.selected()).toBe(h.previous);
    });
  });
}
