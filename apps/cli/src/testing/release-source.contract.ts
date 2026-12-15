import { describe, expect, test } from "bun:test";
import type { ReleaseRequest } from "../domain/stage";
import type { ReleaseSource } from "../ports";

export function releaseSourceContract(
  label: string,
  setup: () => Promise<{
    source: ReleaseSource;
    request: ReleaseRequest;
    newestCommit: string;
    close: () => Promise<void>;
  }>,
) {
  describe(`release source: ${label}`, () => {
    test("chooses a complete release for the requested repository and platform", async () => {
      const h = await setup();
      try {
        const result = await h.source.latest(h.request);
        expect(result.kind).toBe("release");
        if (result.kind !== "release") return;
        expect(result.input.commit).toBe(h.newestCommit);
        expect(result.input.platform).toBe(h.request.platform);
        expect(result.input.repository).toBe(h.request.repository);
        expect(result.input.index.length).toBeGreaterThan(0);
        expect(result.input.archive.length).toBeGreaterThan(0);
        expect(result.identity.commit).toBe(result.input.commit);
      } finally {
        await h.close();
      }
    });

    test("rejects an invalid repository and unsupported platform", async () => {
      const h = await setup();
      try {
        expect(
          (await h.source.latest({ ...h.request, repository: "../other" }))
            .kind,
        ).toBe("refused");
        expect(
          (
            await h.source.latest({
              ...h.request,
              platform: "windows" as "linux-x64",
            })
          ).kind,
        ).toBe("refused");
        expect(
          (
            await h.source.latest({
              ...h.request,
              selection: { kind: "tag", tag: "v9.9.9" },
            })
          ).kind,
        ).toBe("refused");
      } finally {
        await h.close();
      }
    });
  });
}
