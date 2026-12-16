import { expect, test } from "bun:test";
import { observe } from "../../src/app/handle-fact.ts";
import { studio } from "./harness.ts";

test("observes only deliveries under files/, excludes unsupported files, and preserves fields", async () => {
  const s = studio();
  const fields = s.content.put('{"fields":[]}');
  const text = s.content.put("hello");
  const spec = s.content.put("# Spec");
  const html = s.content.put("<html></html>");
  const badJson = s.content.put("{");
  const result = await observe(
    s.ports,
    [
      { path: "fields.json", hash: fields, size: 13 },
      { path: "spec.md", hash: spec, size: 6 },
      { path: "nested/report.md", hash: spec, size: 6 },
      { path: "rollout.json", hash: badJson, size: 1 },
      { path: "files", hash: text, size: 5 },
      { path: "files/nested/report.md", hash: text, size: 5 },
      { path: "files/index.html", hash: html, size: 13 },
      { path: "files/fields.json", hash: fields, size: 13 },
    ],
    false,
  );
  expect(result.fields).toEqual({ parsed: { fields: [] } });
  expect(result.generated).toEqual({
    files: [
      {
        path: "files/nested/report.md",
        hash: text,
        size: 5,
        name: "report.md",
        mediaType: "text/markdown",
      },
    ],
    problems: [],
  });
});

test("reports missing, corrupt, incorrectly sized and invalid generated content", async () => {
  const s = studio();
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const hash = s.content.put(png);
  const corrupt = s.content.put("original");
  s.content.plant(corrupt, new TextEncoder().encode("changed"));
  const badJson = s.content.put("{");
  const result = await observe(
    s.ports,
    [
      { path: "files/wrong.json", hash, size: png.length },
      { path: "files/bad.json", hash: badJson, size: 1 },
      { path: "files/size.png", hash, size: 1 },
      { path: "files/corrupt.txt", hash: corrupt, size: 8 },
      { path: "files/missing.txt", hash: "missing", size: 1 },
      { path: "files/folder/", hash, size: png.length },
      { path: "files/other/", hash: badJson, size: 1 },
    ],
    false,
  );
  expect(result.generated.files).toEqual([]);
  expect(result.generated.problems).toEqual([
    "files/wrong.json: content does not match extension",
    "files/bad.json: invalid JSON",
    "the size of files/size.png does not match its content",
    "the content of files/corrupt.txt is mismatch",
    "the content of files/missing.txt is not stored",
    "files/other/: invalid name",
  ]);
  expect(result.fields).toEqual({ problem: "it is not in the output" });
});

test("checks hashes even when the content port returns damaged bytes as found", async () => {
  const s = studio();
  const hash = s.content.put("original");
  const ports = {
    ...s.ports,
    content: {
      ...s.ports.content,
      read: async () => ({
        kind: "found" as const,
        bytes: new TextEncoder().encode("modified"),
      }),
    },
  };
  const result = await observe(
    ports,
    [{ path: "files/file.txt", hash, size: 8 }],
    false,
  );
  expect(result.generated.problems).toEqual([
    "the hash of files/file.txt does not match its content",
  ]);
});

test("checks fields size and hash before parsing", async () => {
  const s = studio();
  const text = '{"fields":["é"]}';
  const bytes = new TextEncoder().encode(text);
  const hash = s.content.put(bytes);
  const wrongSize = await observe(
    s.ports,
    [{ path: "fields.json", hash, size: text.length }],
    false,
  );
  expect(wrongSize.fields).toEqual({
    problem: "its size does not match its content",
  });
  const ports = {
    ...s.ports,
    content: {
      ...s.ports.content,
      read: async () => ({
        kind: "found" as const,
        bytes: new TextEncoder().encode('{"fields":["x"]} '),
      }),
    },
  };
  const wrongHash = await observe(
    ports,
    [{ path: "fields.json", hash, size: bytes.byteLength }],
    false,
  );
  expect(wrongHash.fields).toEqual({
    problem: "its hash does not match its content",
  });
});
