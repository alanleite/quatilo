import { expect, test } from "bun:test";
import {
  createArchiveReader,
  gunzipBounded,
} from "../../src/adapters/archive-reader";
import {
  maximumFileBytes,
  releasePrograms,
  schemaFiles,
} from "../../src/domain/manifest";
import { archiveReaderContract } from "../../src/testing/archive-reader.contract";

async function fixture() {
  const files = Object.fromEntries(
    [...releasePrograms, ...schemaFiles].map((name) => [name, name]),
  );
  const valid = await new Bun.Archive(files, { compress: "gzip" }).bytes();
  return {
    valid,
    digest: `sha256:${new Bun.CryptoHasher("sha256").update(valid).digest("hex")}`,
    files,
    manifest: {
      commit: "a".repeat(40),
      timestamp: "2026-12-11T12:00:00Z",
      platform: "linux-x64" as const,
      schema: `sha256:${"b".repeat(64)}`,
      files: Object.fromEntries(
        Object.entries(files).map(([name, value]) => [
          name,
          `sha256:${new Bun.CryptoHasher("sha256").update(value).digest("hex")}`,
        ]),
      ),
    },
  };
}

archiveReaderContract("gzip tar", async () => {
  const f = await fixture();
  return {
    reader: createArchiveReader(),
    manifest: f.manifest,
    valid: f.valid,
    invalid: new Uint8Array([1, 2, 3]),
    digest: f.digest,
  };
});

function fixChecksum(tar: Uint8Array) {
  tar.fill(32, 148, 156);
  const sum = tar.subarray(0, 512).reduce((value, byte) => value + byte, 0);
  tar.set(
    new TextEncoder().encode(`${sum.toString(8).padStart(6, "0")}\0 `),
    148,
  );
}

test("rejects links, traversal, duplicate entries, bad checksums and hidden data", async () => {
  const f = await fixture();
  const raw = Bun.gunzipSync(f.valid);
  const link = raw.slice();
  link[156] = 50;
  fixChecksum(link);
  const hardlink = raw.slice();
  hardlink[156] = 49;
  fixChecksum(hardlink);
  const pax = raw.slice();
  pax[156] = 120;
  fixChecksum(pax);
  const traversal = raw.slice();
  traversal.fill(0, 0, 100);
  traversal.set(new TextEncoder().encode("../outside"), 0);
  fixChecksum(traversal);
  const duplicate = new Uint8Array(raw.length + 1024);
  duplicate.set(raw.subarray(0, 1024));
  duplicate.set(raw, 1024);
  const checksum = raw.slice();
  checksum[0] ^= 1;
  const oversized = raw.slice();
  oversized.set(
    new TextEncoder().encode(
      `${(maximumFileBytes + 1).toString(8).padStart(11, "0")} `,
    ),
    124,
  );
  fixChecksum(oversized);
  const trailing = raw.slice();
  trailing[trailing.length - 1] = 1;
  for (const tar of [
    link,
    hardlink,
    pax,
    traversal,
    duplicate,
    checksum,
    oversized,
    trailing,
  ]) {
    const compressed = Bun.gzipSync(tar);
    const digest = `sha256:${new Bun.CryptoHasher("sha256").update(compressed).digest("hex")}`;
    expect(
      await createArchiveReader().read(compressed, f.manifest, digest),
    ).toEqual({
      kind: "invalid",
    });
  }
});

test("decompression stops when the output limit is exceeded", async () => {
  const compressed = Bun.gzipSync(new Uint8Array(4096));
  expect(await gunzipBounded(compressed, 1024)).toBeNull();
});
