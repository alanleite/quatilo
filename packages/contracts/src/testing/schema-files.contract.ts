import { describe, expect, test } from "bun:test";
import type { SchemaFiles } from "../ports";

/**
 * The behavior every SchemaFiles must have. `create` returns a new, empty
 * folder each time; the folder may not exist yet.
 */
export function schemaFilesContract(
  name: string,
  create: () => SchemaFiles,
): void {
  describe(`SchemaFiles contract: ${name}`, () => {
    test("a new folder lists nothing and reads nothing", () => {
      const files = create();
      expect(files.list()).toEqual([]);
      expect(files.read("version.approved.v1.json")).toBeUndefined();
    });

    test("a written file is listed and read back byte for byte", () => {
      const files = create();
      const content = '{\n  "title": "ação ✓"\n}\n';
      files.write("version.approved.v1.json", content);
      expect(files.list()).toEqual(["version.approved.v1.json"]);
      expect(files.read("version.approved.v1.json")).toBe(content);
    });

    test("writing again replaces the content", () => {
      const files = create();
      files.write("session.run.v1.json", "{}\n");
      files.write("session.run.v1.json", '{ "a": 1 }\n');
      expect(files.read("session.run.v1.json")).toBe('{ "a": 1 }\n');
      expect(files.list()).toEqual(["session.run.v1.json"]);
    });

    test("names are listed sorted", () => {
      const files = create();
      for (const name of ["session.run.v1.json", "notes.json", "a.v2.json"])
        files.write(name, "{}\n");
      expect(files.list()).toEqual([
        "a.v2.json",
        "notes.json",
        "session.run.v1.json",
      ]);
    });

    test("remove deletes only that file, and an absent file is ignored", () => {
      const files = create();
      files.write("version.approved.v1.json", "{}\n");
      files.write("session.run.v1.json", "{}\n");
      files.remove("version.approved.v1.json");
      files.remove("absent.v1.json");
      expect(files.list()).toEqual(["session.run.v1.json"]);
      expect(files.read("version.approved.v1.json")).toBeUndefined();
    });
  });
}
