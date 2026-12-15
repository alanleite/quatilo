import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fingerprint } from "@quatilo/release-schema";
import { fingerprintTree } from "./release-fingerprint.ts";
import { schemaFiles } from "./schema-files.ts";

test("release fingerprint includes file order and contents", () => {
  const files = [
    { file: "first.sql", text: "select 1;" },
    { file: "second.sql", text: "select 2;" },
  ];
  expect(fingerprint(files)).toBe(
    "sha256:d41e0418934b49486af969dfd97784ec5bb3562fa83c711201d1ffe5c21c15dd",
  );
  expect(fingerprint(files.toReversed())).not.toBe(fingerprint(files));
  expect(
    fingerprint([{ ...files[0], file: "renamed.sql" }, files[1]]),
  ).not.toBe(fingerprint(files));
  expect(fingerprint([{ ...files[0], text: "select 3;" }, files[1]])).not.toBe(
    fingerprint(files),
  );
});

test("an installed tree hashes its ordered SQL, and a change changes the result", async () => {
  const root = mkdtempSync(join(tmpdir(), "quatilo-schema-"));
  try {
    for (const file of schemaFiles) {
      const path = join(root, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, file);
    }
    const before = await fingerprintTree(root);
    expect(before).toBe(
      fingerprint(schemaFiles.map((file) => ({ file, text: file }))),
    );
    writeFileSync(join(root, schemaFiles[0]), "changed");
    expect(await fingerprintTree(root)).not.toBe(before);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("an installed tree with missing SQL is refused", async () => {
  const root = mkdtempSync(join(tmpdir(), "quatilo-schema-"));
  try {
    await expect(fingerprintTree(root)).rejects.toThrow();
  } finally {
    rmSync(root, { recursive: true });
  }
});
