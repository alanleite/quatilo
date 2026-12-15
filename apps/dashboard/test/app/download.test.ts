import { describe, expect, test } from "bun:test";
import {
  downloadContent,
  downloadZip,
  zipEntriesOf,
} from "../../src/app/download.ts";
import { downloadLimit, zipFileLimit } from "../../src/domain/rows.ts";
import type { DevDatabase } from "../../src/ports.ts";
import { createFakeDevDatabase } from "../../src/testing/dev-database.fake.ts";
import { hashes, standardSeed } from "../../src/testing/seed.ts";

const body = async (parts: readonly Uint8Array[]) =>
  new Uint8Array(await new Blob([...parts] as BlobPart[]).arrayBuffer());
const secret = `sha256:${"4".repeat(64)}`;
const seed = {
  ...standardSeed,
  contents: [
    ...standardSeed.contents,
    { hash: secret, bytes: new TextEncoder().encode("token=abcdef123456\n") },
  ],
};

describe("downloadContent", () => {
  test("sends a whole text content, masked, under a safe name", async () => {
    const db = createFakeDevDatabase(seed);
    const read = await downloadContent({ db })(secret, "../env/.secrets");
    if (!read.ok) throw new Error(read.problem.message);
    expect(read.data.filename).toBe("secrets");
    expect(read.data.contentType).toBe("text/plain; charset=utf-8");
    expect(new TextDecoder().decode(await body(read.data.parts))).toBe(
      "token=•••\n",
    );
  });

  test("sends a binary content as stored", async () => {
    const db = createFakeDevDatabase(seed);
    const read = await downloadContent({ db })(hashes.binary, null);
    if (!read.ok) throw new Error(read.problem.message);
    expect(read.data.contentType).toBe("application/octet-stream");
    expect([...(await body(read.data.parts))]).toEqual([137, 80, 0, 255]);
  });

  test("refuses a malformed hash without asking, an unknown hash, a missing table and a too large content", async () => {
    let asked = 0;
    const base = createFakeDevDatabase(seed);
    const db: DevDatabase = {
      ...base,
      content: (hash, max) => {
        asked += 1;
        return base.content(hash, max);
      },
    };
    const malformed = await downloadContent({ db })("sha256:xyz", "a");
    expect(malformed.ok ? null : malformed.problem.message).toContain(
      "not a content hash",
    );
    expect(asked).toBe(0);
    const unknown = await downloadContent({ db })(hashes.unknown, "a");
    expect(unknown.ok ? null : unknown.problem.message).toContain("no content");
    const missing = await downloadContent({
      db: createFakeDevDatabase(seed, { missing: ["contents"] }),
    })(hashes.spec, "a");
    expect(missing.ok ? null : missing.problem.kind).toBe("missing-table");
    const huge: DevDatabase = {
      ...base,
      content: async () => ({
        ok: true,
        data: { size: downloadLimit + 1, head: new Uint8Array(1) },
      }),
    };
    const tooLarge = await downloadContent({ db: huge })(hashes.spec, "a");
    expect(tooLarge.ok ? null : tooLarge.problem.message).toContain(
      "larger than",
    );
  });
});

describe("downloadZip", () => {
  test("reads hash:path pairs and refuses a malformed one", () => {
    expect(zipEntriesOf([`${hashes.spec}:output/spec.md`])).toEqual([
      { hash: hashes.spec, path: "output/spec.md" },
    ]);
    expect(zipEntriesOf(["output/spec.md"])).toBeNull();
    expect(zipEntriesOf(["sha256:abc:x"])).toBeNull();
  });

  test("zips the files, masked, with unique safe paths", async () => {
    const db = createFakeDevDatabase(seed);
    const read = await downloadZip({ db })(
      [
        { hash: hashes.spec, path: "output/spec.md" },
        { hash: hashes.spec, path: "output/spec.md" },
        { hash: secret, path: "../evidence/env" },
      ],
      "short note 22",
    );
    if (!read.ok) throw new Error(read.problem.message);
    expect(read.data.filename).toBe("short_note_22.zip");
    expect(read.data.contentType).toBe("application/zip");
    const zip = new TextDecoder("latin1").decode(await body(read.data.parts));
    expect(zip).toContain("output/spec.md");
    expect(zip).toContain("output/spec-2.md");
    expect(zip).toContain("evidence/env");
    expect(zip).toContain("token=•••".replace("•••", ""));
    expect(zip).not.toContain("abcdef123456");
  });

  test("refuses no files, too many files, a malformed list and an unknown content", async () => {
    const db = createFakeDevDatabase(seed);
    const zip = downloadZip({ db });
    expect((await zip([], null)).ok).toBe(false);
    expect((await zip(null, null)).ok).toBe(false);
    const many = Array.from({ length: zipFileLimit + 1 }, () => ({
      hash: hashes.spec,
      path: "a",
    }));
    const tooMany = await zip(many, null);
    expect(tooMany.ok ? null : tooMany.problem.message).toContain("more than");
    const unknown = await zip([{ hash: hashes.unknown, path: "a" }], null);
    expect(unknown.ok ? null : unknown.problem.message).toContain("no content");
  });
});
