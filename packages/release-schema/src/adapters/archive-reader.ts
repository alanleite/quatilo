import {
  maximumArchiveEntries,
  maximumBundleBytes,
  maximumFileBytes,
  readManifest,
} from "../domain/manifest";
import type { ArchiveReader } from "../ports";

const block = 512;
const maximumTarBytes =
  maximumBundleBytes + maximumArchiveEntries * block * 2 + 16 * 1024;
const maximumCompressedBytes = maximumBundleBytes + 16 * 1024 * 1024;

export async function gunzipBounded(
  bytes: Uint8Array,
  maximum: number,
): Promise<Uint8Array | null> {
  try {
    const stream = new Blob([bytes as BlobPart])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"));
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      length += next.value.byteLength;
      if (length > maximum) {
        await reader.cancel();
        return null;
      }
      chunks.push(next.value);
    }
    const output = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return output;
  } catch {
    return null;
  }
}

const text = (bytes: Uint8Array): string => {
  const end = bytes.indexOf(0);
  return new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end));
};

const octal = (bytes: Uint8Array): number | null => {
  const value = text(bytes).trim();
  if (!/^[0-7]+$/.test(value)) return null;
  const parsed = Number.parseInt(value, 8);
  return Number.isSafeInteger(parsed) ? parsed : null;
};

export function createArchiveReader(): ArchiveReader {
  return {
    async read(bytes, rawManifest, expectedDigest) {
      const parsed = readManifest(rawManifest);
      if (
        parsed.kind !== "manifest" ||
        !ArrayBuffer.isView(bytes) ||
        bytes.BYTES_PER_ELEMENT !== 1 ||
        bytes.byteLength > maximumCompressedBytes ||
        typeof expectedDigest !== "string" ||
        !/^sha256:[0-9a-f]{64}$/.test(expectedDigest)
      )
        return { kind: "invalid" };
      let archive: Uint8Array;
      try {
        archive = new Uint8Array(bytes);
      } catch {
        return { kind: "invalid" };
      }
      if (
        `sha256:${new Bun.CryptoHasher("sha256").update(archive).digest("hex")}` !==
        expectedDigest
      )
        return { kind: "invalid" };
      const tar = await gunzipBounded(archive, maximumTarBytes);
      if (!tar || tar.length % block !== 0) return { kind: "invalid" };
      const files = new Map<string, Uint8Array>();
      let offset = 0;
      let total = 0;
      let ended = false;
      while (offset + block <= tar.length) {
        const header = tar.subarray(offset, offset + block);
        if (header.every((byte) => byte === 0)) {
          if (
            offset + block * 2 > tar.length ||
            tar.subarray(offset).some((byte) => byte !== 0)
          )
            return { kind: "invalid" };
          ended = true;
          break;
        }
        const checksum = octal(header.subarray(148, 156));
        let sum = 0;
        for (let i = 0; i < block; i++)
          sum += i >= 148 && i < 156 ? 32 : header[i];
        const size = octal(header.subarray(124, 136));
        const name = text(header.subarray(0, 100));
        const prefix = text(header.subarray(345, 500));
        if (
          checksum === null ||
          checksum !== sum ||
          text(header.subarray(257, 263)) !== "ustar" ||
          (header[156] !== 48 && header[156] !== 0) ||
          prefix !== "" ||
          size === null ||
          size > maximumFileBytes ||
          !Object.hasOwn(parsed.value.files, name) ||
          files.has(name)
        )
          return { kind: "invalid" };
        total += size;
        if (total > maximumBundleBytes) return { kind: "invalid" };
        const start = offset + block;
        const end = start + size;
        const next = start + Math.ceil(size / block) * block;
        if (
          next > tar.length ||
          tar.subarray(end, next).some((byte) => byte !== 0)
        )
          return { kind: "invalid" };
        const data = tar.subarray(start, end);
        const digest = new Bun.CryptoHasher("sha256")
          .update(data)
          .digest("hex");
        if (`sha256:${digest}` !== parsed.value.files[name])
          return { kind: "invalid" };
        files.set(name, data.slice());
        offset = next;
      }
      if (!ended || files.size !== Object.keys(parsed.value.files).length)
        return { kind: "invalid" };
      return { kind: "files", files };
    },
  };
}
