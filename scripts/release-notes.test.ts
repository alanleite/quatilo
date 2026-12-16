import { expect, test } from "bun:test";
import { tagNotes } from "./release-notes";

const [tagSha, commit] = ["a", "b"].map((digit) => digit.repeat(40));
const ref = (type: string, tag = "v0.2.0") => [
  { ref: `refs/tags/${tag}`, object: { type, sha: tagSha } },
];
const annotated =
  (message: unknown, options: Record<string, unknown> = {}) =>
  (sha: string) =>
    sha === tagSha
      ? {
          tag: "v0.2.0",
          message,
          object: { type: "commit", sha: commit },
          ...options,
        }
      : null;

test("the notes are the annotated tag's message without its signature", () => {
  const notes = "## Added\n\n- Artifact tags ([#21](https://example.test/21))";
  expect(tagNotes("v0.2.0", ref("tag"), annotated(`${notes}\n`))).toBe(notes);
  expect(
    tagNotes(
      "v0.2.0",
      ref("tag"),
      annotated(
        `${notes}\n-----BEGIN SSH SIGNATURE-----\nabc\n-----END SSH SIGNATURE-----\n`,
      ),
    ),
  ).toBe(notes);
  expect(
    tagNotes(
      "v0.2.0",
      [...ref("tag", "v0.2.0-extra"), ...ref("tag")],
      annotated(notes),
    ),
  ).toBe(notes);
});

test("refuses a lightweight, missing, foreign or empty tag", () => {
  expect(() => tagNotes("v0.2.0", ref("commit"), annotated("x"))).toThrow(
    "lightweight",
  );
  expect(() => tagNotes("v0.2.0", [], annotated("x"))).toThrow("not exist");
  expect(() => tagNotes("v0.2.0", null, annotated("x"))).toThrow("cannot read");
  expect(() =>
    tagNotes("v0.2.0", ref("tag"), annotated("x", { tag: "v0.1.0" })),
  ).toThrow("does not tag a commit");
  expect(() =>
    tagNotes(
      "v0.2.0",
      ref("tag"),
      annotated("x", { object: { type: "tree", sha: commit } }),
    ),
  ).toThrow("does not tag a commit");
  for (const message of ["", "  \n", null])
    expect(() => tagNotes("v0.2.0", ref("tag"), annotated(message))).toThrow(
      "empty message",
    );
  expect(() =>
    tagNotes("v0.2.0", ref("tag"), annotated("x".repeat(100_001))),
  ).toThrow("exceed");
});
