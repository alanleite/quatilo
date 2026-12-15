import { describe, expect, test } from "bun:test";
import { decideOutput, type OutputEntry } from "../../src/domain/output.ts";

const folder = (path: string): OutputEntry => ({
  path,
  kind: "folder",
  size: 0,
});
const file = (path: string, size = 1): OutputEntry => ({
  path,
  kind: "file",
  size,
});
const other = (path: string): OutputEntry => ({ path, kind: "other", size: 0 });

const base = [folder("output"), folder("output/files")];

describe("decideOutput", () => {
  test("every file under output/files/, in path order, nested ones included", () => {
    expect(
      decideOutput([
        ...base,
        file("output/files/spec.md", 5120),
        folder("output/files/images"),
        file("output/files/images/flow.png", 300),
        file("output/files/a.md", 3),
      ]),
    ).toEqual({
      kind: "collect",
      files: [
        { path: "a.md", source: "output/files/a.md", size: 3 },
        {
          path: "images/flow.png",
          source: "output/files/images/flow.png",
          size: 300,
        },
        { path: "spec.md", source: "output/files/spec.md", size: 5120 },
      ],
    });
  });

  test("an empty output and empty folders give no files", () => {
    expect(decideOutput([...base, folder("output/files/empty")])).toEqual({
      kind: "collect",
      files: [],
    });
  });

  test("a link, device or pipe under output/files/ is invalid", () => {
    const decision = decideOutput([
      ...base,
      file("output/files/a.md"),
      other("output/files/deep/link"),
    ]);
    expect(decision).toEqual({
      kind: "invalid",
      reason: "output/files/deep/link is not a plain file or folder",
    });
  });

  test("output/ or output/files/ not a plain folder, or missing, is invalid", () => {
    expect(decideOutput([other("output")]).kind).toBe("invalid");
    expect(decideOutput([folder("output"), other("output/files")]).kind).toBe(
      "invalid",
    );
    expect(decideOutput([folder("output"), file("output/files")]).kind).toBe(
      "invalid",
    );
    expect(decideOutput([folder("output")]).kind).toBe("invalid");
    expect(decideOutput([]).kind).toBe("invalid");
  });

  test("output/fields.json, whatever it is, is ignored (spec 005, FR-025)", () => {
    for (const entry of [
      file("output/fields.json"),
      other("output/fields.json"),
      folder("output/fields.json"),
    ])
      expect(decideOutput([...base, entry])).toEqual({
        kind: "collect",
        files: [],
      });
  });

  test("other entries of output/ are ignored", () => {
    expect(
      decideOutput([...base, file("output/notes.txt"), other("output/link")]),
    ).toEqual({ kind: "collect", files: [] });
  });
});
