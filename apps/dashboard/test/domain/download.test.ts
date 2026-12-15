import { describe, expect, test } from "bun:test";
import {
  crc32,
  maskedBytes,
  safeName,
  safePath,
  uniqueNames,
  zipOf,
} from "../../src/domain/download.ts";

const text = (value: string) => new TextEncoder().encode(value);
const joined = (parts: readonly Uint8Array[]) => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

describe("download names", () => {
  test("keep only a plain file name, with a fallback", () => {
    expect(safeName("evidence/messages.json", "x")).toBe("messages.json");
    expect(safeName('a"b\r\nc.md', "x")).toBe("a_b_c.md");
    expect(safeName("../..", "fallback.bin")).toBe("fallback.bin");
    expect(safeName(null, "fallback.bin")).toBe("fallback.bin");
  });

  test("zip paths drop parent steps and roots", () => {
    expect(safePath("/etc/../../passwd", "f")).toBe("etc/passwd");
    expect(safePath("output/images/flow.txt", "f")).toBe(
      "output/images/flow.txt",
    );
    expect(safePath("../", "file-1")).toBe("file-1");
  });

  test("repeated names get a suffix before the extension", () => {
    expect(uniqueNames(["a.md", "a.md", "b", "b", "a.md"])).toEqual([
      "a.md",
      "a-2.md",
      "b",
      "b-2",
      "a-3.md",
    ]);
  });
});

describe("maskedBytes", () => {
  test("masks secrets in text and leaves binary content as stored", () => {
    const masked = maskedBytes(text("key: sk-abcdefghijklmnop1234"));
    expect(masked.text).toBe(true);
    expect(new TextDecoder().decode(masked.bytes)).toBe("key: sk-•••");
    const binary = new Uint8Array([137, 80, 0, 255]);
    expect(maskedBytes(binary)).toEqual({ text: false, bytes: binary });
    const invalid = new Uint8Array([0xc3, 0x28]);
    expect(maskedBytes(invalid).text).toBe(false);
  });
});

describe("zipOf", () => {
  test("CRC-32 matches the standard check value", () => {
    expect(crc32(text("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  test.skipIf(Bun.which("unzip") === null)(
    "stores files so that unzip reads them back",
    async () => {
      const zip = joined(
        zipOf([
          { name: "output/note.md", bytes: text("# Note\n") },
          { name: "evidence/messages.json", bytes: text('{"ok":true}') },
        ]),
      );
      const dir = `${process.env.TMPDIR ?? "/tmp"}/dashboard-zip-${crypto.randomUUID()}`;
      await Bun.write(`${dir}/run.zip`, zip);
      const list = Bun.spawnSync([
        "unzip",
        "-p",
        `${dir}/run.zip`,
        "output/note.md",
      ]);
      expect(list.exitCode).toBe(0);
      expect(list.stdout.toString()).toBe("# Note\n");
      const test = Bun.spawnSync(["unzip", "-t", `${dir}/run.zip`]);
      expect(test.stdout.toString()).toContain("No errors detected");
      Bun.spawnSync(["rm", "-rf", dir]);
    },
  );

  test("an empty zip is just the end record", () => {
    expect(joined(zipOf([]))).toHaveLength(22);
  });
});
