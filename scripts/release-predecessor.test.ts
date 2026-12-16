import { expect, test } from "bun:test";
import { releasePredecessor } from "./release-predecessor";

const [head, previous, older] = [..."abc"].map((digit) => digit.repeat(40));
const build = (commit: string, options = {}) => ({
  tag_name: `release-${commit}`,
  draft: false,
  prerelease: true,
  published_at: "2026-12-15T04:18:15Z",
  ...options,
});
const version = (tag_name: string, options = {}) => ({
  ...build(head),
  prerelease: false,
  tag_name,
  ...options,
});
const candidate = `release-${head}`;
const commits = { "v0.1.0": older, "v0.2.0": previous, "v0.10.0": previous };

test("a build of main starts from the highest published version, never from an old build", () => {
  expect(
    releasePredecessor(
      candidate,
      [
        [
          version("v0.1.0"),
          version("v0.2.0"),
          version("v0.3.0", { draft: true }),
          version("v0.4.0", { prerelease: true }),
          version(`runtime-sources-${head}`),
          build(previous),
          build(older, { prerelease: false }),
        ],
      ],
      false,
      commits,
    ),
  ).toBe("v0.2.0");
  expect(() =>
    releasePredecessor(candidate, [[build(previous)]], false, commits),
  ).toThrow("no published version");
});

test("a build of main skips a version of its own commit", () => {
  expect(
    releasePredecessor(
      candidate,
      [[version("v0.1.0"), version("v0.2.0")]],
      false,
      { "v0.1.0": older, "v0.2.0": head },
    ),
  ).toBe("v0.1.0");
  expect(() =>
    releasePredecessor(candidate, [[version("v0.2.0")]], false, {
      "v0.2.0": head,
    }),
  ).toThrow("no published version");
  expect(() =>
    releasePredecessor(candidate, [[version("v0.9.0")]], false, commits),
  ).toThrow("cannot be resolved");
});

test("a version starts from the highest published version below it", () => {
  const listing = [
    [
      version("v0.1.0"),
      version("v0.10.0"),
      version("v0.9.0"),
      version("v0.11.0", { draft: true }),
      version("v0.10.5", { prerelease: true }),
      build(previous),
    ],
  ];
  expect(releasePredecessor("v0.11.0", listing)).toBe("v0.10.0");
  expect(releasePredecessor("v0.9.5", listing)).toBe("v0.9.0");
  expect(releasePredecessor("v0.10.0", listing)).toBe("v0.9.0");
  expect(() => releasePredecessor("v0.0.9", listing)).toThrow(
    "no published version",
  );
});

test("only a public repository's very first version has no predecessor", () => {
  expect(releasePredecessor("v0.1.0", [[]], true)).toBeNull();
  expect(releasePredecessor(candidate, [[build(previous)]], true)).toBeNull();
  expect(() => releasePredecessor("v0.1.0", [[]])).toThrow(
    "no published version",
  );
});

test("an invalid or ambiguous listing stops the proof", () => {
  expect(() =>
    releasePredecessor("v0.3.0", [[version("v0.1.0"), version("v0.1.0")]]),
  ).toThrow("ambiguous");
  expect(() =>
    releasePredecessor("v0.3.0", [[version("v0.1.0", { published_at: null })]]),
  ).toThrow("publication date missing");
  expect(() => releasePredecessor(candidate, [null])).toThrow("invalid");
  expect(() => releasePredecessor("v1.0", [[]])).toThrow("invalid release tag");
});
