import { describe, expect, test } from "bun:test";
import type { StageInput } from "../domain/stage";
import type { ReleaseStager } from "../ports";

export function releaseStagerContract(
  label: string,
  setup: () => Promise<{
    stager: ReleaseStager;
    input: StageInput;
    schema: string;
    read: (folder: string, file: string) => Promise<string | null>;
    entries: () => Promise<readonly string[]>;
  }>,
) {
  describe(`release stager: ${label}`, () => {
    test("refuses unverified or changed inputs without creating a version", async () => {
      const h = await setup();
      const before = await h.entries();
      expect(
        (await h.stager.stage({ ...h.input, evidence: new Uint8Array() })).kind,
      ).toBe("refused");
      expect(
        (await h.stager.stage({ ...h.input, archive: new Uint8Array([0]) }))
          .kind,
      ).toBe("refused");
      expect(
        (await h.stager.stage({ ...h.input, commit: "f".repeat(40) })).kind,
      ).toBe("refused");
      expect(
        (await h.stager.stage({ ...h.input, repository: "other/repository" }))
          .kind,
      ).toBe("refused");
      expect(
        (
          await h.stager.stage({
            ...h.input,
            index: null as unknown as Uint8Array,
          })
        ).kind,
      ).toBe("refused");
      const detached = h.input.index.slice();
      structuredClone(detached.buffer, { transfer: [detached.buffer] });
      expect((await h.stager.stage({ ...h.input, index: detached })).kind).toBe(
        "refused",
      );
      expect(
        (
          await h.stager.stage({
            ...h.input,
            index: new DataView(new ArrayBuffer(4)) as unknown as Uint8Array,
          })
        ).kind,
      ).toBe("refused");
      expect(await h.entries()).toEqual(before);
    });

    test("stages the authenticated platform without altering the inputs", async () => {
      const h = await setup();
      const index = h.input.index.slice();
      const archive = h.input.archive.slice();
      const result = await h.stager.stage(h.input);
      expect(result.kind).toBe("staged");
      if (result.kind !== "staged") return;
      expect(result.commit).toBe(h.input.commit);
      expect(result.schema).toBe(h.schema);
      expect(await h.read(result.folder, "runner")).toBe("runner");
      expect(h.input.index).toEqual(index);
      expect(h.input.archive).toEqual(archive);
    });
  });
}
