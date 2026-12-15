import { expect, test } from "bun:test";
import { releasePredecessor } from "./release-predecessor";

const [head, gap, previous, older, unrelated] = [..."abcde"].map((digit) =>
  digit.repeat(40),
);
const history = [head, gap, previous, older];
const release = (commit: string, options = {}) => ({
  tag_name: `release-${commit}`,
  draft: false,
  prerelease: false,
  published_at: "2026-12-15T04:18:15Z",
  ...options,
});
const stable = (tag_name: string, options = {}) => ({
  ...release(head),
  tag_name,
  ...options,
});
const candidate = `release-${head}`;

test("a test build starts from the nearest published first-parent release, pre-release or not", () => {
  expect(
    releasePredecessor(candidate, history, [
      [
        release(older),
        release(unrelated),
        release(head),
        release(gap, { draft: true }),
      ],
      [release(previous, { prerelease: true })],
    ]),
  ).toBe(`release-${previous}`);
  expect(
    releasePredecessor(candidate, history, [
      [release(older), stable("v0.1.0")],
    ]),
  ).toBe(`release-${older}`);
});

test("a test build starts from a published stable version on its first-parent history", () => {
  expect(
    releasePredecessor(
      candidate,
      history,
      [
        [
          stable("v0.1.0"),
          stable("v0.2.0", { prerelease: true }),
          stable(`runtime-sources-${gap}`),
        ],
      ],
      true,
      { "v0.1.0": older, "v0.2.0": gap },
    ),
  ).toBe("v0.1.0");
  expect(
    releasePredecessor(
      candidate,
      history,
      [[stable("v0.1.0"), release(previous)]],
      false,
      { "v0.1.0": older },
    ),
  ).toBe(`release-${previous}`);
  expect(
    releasePredecessor(
      candidate,
      history,
      [[stable("v0.1.0"), release(older)]],
      false,
      { "v0.1.0": previous },
    ),
  ).toBe("v0.1.0");
  expect(() =>
    releasePredecessor(candidate, history, [[stable("v0.1.0")]], false, {
      "v0.1.0": unrelated,
    }),
  ).toThrow("first-parent history");
});

test("a stable version starts from the highest published stable version below it", () => {
  const listing = [
    [
      stable("v0.1.0"),
      stable("v0.10.0"),
      stable("v0.9.0"),
      stable("v0.11.0", { draft: true }),
      stable("v0.10.5", { prerelease: true }),
      release(previous, { prerelease: true }),
    ],
  ];
  expect(releasePredecessor("v0.11.0", history, listing)).toBe("v0.10.0");
  expect(releasePredecessor("v0.9.5", history, listing)).toBe("v0.9.0");
});

test("the first stable version starts from the nearest published test build", () => {
  expect(
    releasePredecessor("v0.1.0", history, [
      [release(previous, { prerelease: true }), release(older)],
    ]),
  ).toBe(`release-${previous}`);
  expect(
    releasePredecessor("v0.1.0", history, [[stable("v0.2.0"), release(older)]]),
  ).toBe(`release-${older}`);
});

test("only a public repository's very first release has no predecessor", () => {
  expect(releasePredecessor(candidate, history, [[]], true)).toBeNull();
  expect(
    releasePredecessor(candidate, history, [[release(head)]], true),
  ).toBeNull();
  expect(() => releasePredecessor(candidate, history, [[]])).toThrow(
    "no published release",
  );
  expect(() =>
    releasePredecessor(candidate, history, [[release(unrelated)]], true),
  ).toThrow("first-parent history");
});

test("a missing, invalid or ambiguous published predecessor stops the proof", () => {
  expect(() =>
    releasePredecessor(candidate, history, [
      [release(head), release(unrelated)],
    ]),
  ).toThrow("no published release");
  expect(() =>
    releasePredecessor(candidate, history, [
      [release(previous), release(previous)],
    ]),
  ).toThrow("ambiguous");
  expect(() =>
    releasePredecessor(candidate, history, [
      [release(previous, { published_at: null })],
    ]),
  ).toThrow("publication date missing");
  expect(() => releasePredecessor(candidate, history, [null])).toThrow(
    "invalid",
  );
  expect(() => releasePredecessor("v1.0", history, [[]])).toThrow(
    "invalid release tag",
  );
});
