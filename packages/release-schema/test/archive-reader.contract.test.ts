import { releasePrograms, schemaFiles } from "../src/domain/manifest";
import { archiveReaderContract } from "../src/testing/archive-reader.contract";
import { createFakeArchiveReader } from "../src/testing/archive-reader.fake";

archiveReaderContract("fake", async () => {
  const files = new Map(
    [...releasePrograms, ...schemaFiles].map((name) => [
      name,
      new TextEncoder().encode(name),
    ]),
  );
  const token = new Uint8Array([1]);
  return {
    reader: createFakeArchiveReader(token, files),
    valid: token,
    invalid: new Uint8Array([2]),
    digest: `sha256:${new Bun.CryptoHasher("sha256").update(token).digest("hex")}`,
    manifest: {
      commit: "a".repeat(40),
      timestamp: "2026-12-11T12:00:00Z",
      platform: "linux-x64",
      schema: `sha256:${"b".repeat(64)}`,
      files: Object.fromEntries(
        [...files].map(([name, bytes]) => [
          name,
          `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`,
        ]),
      ),
    },
  };
});
