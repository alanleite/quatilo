import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diskSchemaFiles } from "../../src/adapters/disk-schema-files";
import { schemaFilesContract } from "../../src/testing/schema-files.contract";

const root = mkdtempSync(join(tmpdir(), "quatilo-contracts-"));
let folders = 0;

afterAll(() => rmSync(root, { recursive: true, force: true }));

/** A folder that does not exist yet, so the first write must create it. */
function newFolder(): string {
  folders += 1;
  return join(root, `schemas-${folders}`);
}

schemaFilesContract("disk", () => diskSchemaFiles(newFolder()));

test("the disk adapter lists only regular files", () => {
  const dir = newFolder();
  mkdirSync(join(dir, "nested.v1.json"), { recursive: true });
  writeFileSync(join(dir, "version.approved.v1.json"), "{}\n");
  expect(diskSchemaFiles(dir).list()).toEqual(["version.approved.v1.json"]);
});
