import { describe, expect, test } from "bun:test";
import { runLayout } from "../../src/domain/layout.ts";

const hash = (c: string) => `sha256:${c.repeat(64)}`;

describe("runLayout", () => {
  test("each input file under its artifact, subfolders kept", () => {
    const layout = runLayout({
      versions: [
        {
          name: "brief",
          version: 2,
          files: [
            { path: "brief.md", hash: hash("a") },
            { path: "images/flow.png", hash: hash("b") },
          ],
        },
        {
          name: "notes",
          version: 1,
          files: [{ path: "a/b/c.txt", hash: hash("c") }],
        },
      ],
      input: { comment: "small" },
    });
    expect(layout.files).toEqual([
      {
        path: "versions/brief/brief.md",
        source: { kind: "content", hash: hash("a") },
      },
      {
        path: "versions/brief/images/flow.png",
        source: { kind: "content", hash: hash("b") },
      },
      {
        path: "versions/notes/a/b/c.txt",
        source: { kind: "content", hash: hash("c") },
      },
      {
        path: "input/input.json",
        source: { kind: "text", text: '{"comment":"small"}' },
      },
    ]);
  });

  test("a code request adds repos and git, and nothing else; an artifact request neither (spec 015)", () => {
    const plain = runLayout({ versions: [], input: null });
    const code = runLayout({
      versions: [],
      input: null,
      code: { branch: "quatilo/a", prepare: "continue" },
    });
    expect(plain.folders).not.toContain("repos");
    expect(code.folders).toEqual([...plain.folders, "repos", "git"]);
    expect(code.files).toEqual(plain.files);
  });

  test("input.json holds null when there is no input", () => {
    expect(runLayout({ versions: [], input: null }).files).toEqual([
      { path: "input/input.json", source: { kind: "text", text: "null" } },
    ]);
  });

  test("an empty output/files/ and a folder for every artifact, files or not", () => {
    expect(
      runLayout({
        versions: [{ name: "empty", version: 1, files: [] }],
        input: null,
      }).folders,
    ).toEqual([
      "versions",
      "versions/empty",
      "input",
      "output",
      "output/files",
    ]);
  });

  test("nothing is written under output/", () => {
    const layout = runLayout({
      versions: [
        { name: "a", version: 1, files: [{ path: "x", hash: hash("a") }] },
      ],
      input: [1, 2],
    });
    expect(layout.files.some((f) => f.path.startsWith("output/"))).toBe(false);
  });
});
