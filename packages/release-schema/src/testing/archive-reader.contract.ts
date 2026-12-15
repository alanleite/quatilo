import { describe, expect, test } from "bun:test";
import type { Manifest } from "../domain/manifest";
import type { ArchiveReader } from "../ports";

export function archiveReaderContract(
  label: string,
  setup: () => Promise<{
    reader: ArchiveReader;
    manifest: Manifest;
    valid: Uint8Array;
    invalid: Uint8Array;
    digest: string;
  }>,
) {
  describe(`archive reader: ${label}`, () => {
    test("returns only the verified files and refuses malformed data", async () => {
      const h = await setup();
      const result = await h.reader.read(h.valid, h.manifest, h.digest);
      expect(result.kind).toBe("files");
      if (result.kind === "files") {
        expect([...result.files.keys()].toSorted()).toEqual(
          Object.keys(h.manifest.files).toSorted(),
        );
        expect(new TextDecoder().decode(result.files.get("runner"))).toBe(
          "runner",
        );
        expect(result.files.get("runner")?.buffer).not.toBe(
          result.files.get("studio")?.buffer,
        );
      }
      const mutable = h.valid.slice();
      const pending = h.reader.read(mutable, h.manifest, h.digest);
      mutable.fill(0);
      expect((await pending).kind).toBe("files");
      expect(await h.reader.read(h.invalid, h.manifest, h.digest)).toEqual({
        kind: "invalid",
      });
      expect(
        await h.reader.read(h.valid, h.manifest, `sha256:${"0".repeat(64)}`),
      ).toEqual({ kind: "invalid" });
      const detached = h.valid.slice();
      structuredClone(detached.buffer, { transfer: [detached.buffer] });
      expect(await h.reader.read(detached, h.manifest, h.digest)).toEqual({
        kind: "invalid",
      });
      expect(
        await h.reader.read(
          new DataView(new ArrayBuffer(4)) as unknown as Uint8Array,
          h.manifest,
          h.digest,
        ),
      ).toEqual({ kind: "invalid" });
      expect(
        await h.reader.read(
          null as unknown as Uint8Array,
          h.manifest,
          h.digest,
        ),
      ).toEqual({ kind: "invalid" });
      expect(
        await h.reader.read(
          h.valid,
          {
            ...h.manifest,
            files: { ...h.manifest.files, runner: `sha256:${"0".repeat(64)}` },
          },
          h.digest,
        ),
      ).toEqual({ kind: "invalid" });
    });
  });
}
