import type { ArchiveReader } from "../ports";
import { readManifest } from "../domain/manifest";

export function createFakeArchiveReader(
  token: Uint8Array,
  files: ReadonlyMap<string, Uint8Array>,
): ArchiveReader {
  return {
    async read(bytes, manifest, expectedDigest) {
      if (
        readManifest(manifest).kind !== "manifest" ||
        !ArrayBuffer.isView(bytes) ||
        bytes.BYTES_PER_ELEMENT !== 1 ||
        typeof expectedDigest !== "string" ||
        `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}` !==
          expectedDigest ||
        bytes.length !== token.length ||
        !bytes.every((byte, index) => byte === token[index]) ||
        [...files.keys()].toSorted().join("\0") !==
          Object.keys(manifest.files).toSorted().join("\0") ||
        [...files].some(
          ([name, data]) =>
            `sha256:${new Bun.CryptoHasher("sha256").update(data).digest("hex")}` !==
            manifest.files[name],
        )
      )
        return { kind: "invalid" };
      return {
        kind: "files",
        files: new Map(
          [...files].map(([name, bytes]) => [name, bytes.slice()]),
        ),
      };
    },
  };
}
