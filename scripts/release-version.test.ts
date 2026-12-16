import { expect, test } from "bun:test";
import { identifyRelease, stableRefusal } from "./release-version";

const [commit, other, third] = ["a", "b", "c"].map((digit) => digit.repeat(40));
const entry = (tag_name: string, options = {}) => ({
  tag_name,
  draft: false,
  prerelease: false,
  published_at: "2026-12-15T04:18:15Z",
  ...options,
});
const commits: Record<string, string> = { "v0.1.0": other, "v0.2.0": third };
const commitOf = (tag: string) => commits[tag] ?? null;

test("main proves a build, a version tag publishes it and a dispatched version rehearses it", () => {
  expect(identifyRelease("refs/heads/main", commit)).toEqual({
    mode: "candidate",
    tag: `release-${commit}`,
    version: "",
  });
  expect(identifyRelease("refs/tags/v0.1.0", commit)).toEqual({
    mode: "stable",
    tag: "v0.1.0",
    version: "v0.1.0",
  });
  for (const ref of ["refs/heads/main", "refs/heads/966-tag-releases"])
    expect(identifyRelease(ref, commit, "v0.2.0")).toEqual({
      mode: "rehearsal",
      tag: "v0.2.0",
      version: "v0.2.0",
    });
});

test("refuses other refs, invalid versions and short commits", () => {
  for (const ref of [
    "refs/heads/feature",
    "refs/tags/v1.0",
    "refs/tags/v0.1.0-rc.1",
    "refs/tags/v01.0.0",
    "refs/tags/release-x",
    `refs/tags/release-${commit}`,
    "refs/pull/1/merge",
    "",
  ])
    expect(() => identifyRelease(ref, commit)).toThrow("refusing to publish");
  expect(() => identifyRelease("refs/heads/main", "abc")).toThrow("full");
  for (const version of ["v0.2", "0.2.0", `release-${commit}`, "latest"])
    expect(() => identifyRelease("refs/heads/main", commit, version)).toThrow(
      "refusing to rehearse",
    );
  expect(() => identifyRelease("refs/tags/v0.2.0", commit, "v0.2.0")).toThrow(
    "on a branch",
  );
});

test("a stable version must be above every other published one and name a new commit", () => {
  const listing = [
    [
      entry("v0.1.0"),
      entry(`release-${commit}`, { prerelease: true }),
      entry("v0.9.0", { draft: true }),
      entry("v0.8.0", { prerelease: true }),
    ],
  ];
  expect(stableRefusal("v0.2.0", commit, listing, commitOf)).toBeNull();
  expect(stableRefusal("v0.1.0", commit, listing, commitOf)).toBeNull();
  expect(stableRefusal("v0.0.9", commit, listing, commitOf)).toContain(
    "must be greater than the published v0.1.0",
  );
  expect(
    stableRefusal("v0.2.0", commit, [[entry("v0.10.0")]], commitOf),
  ).toContain("must be greater");
  expect(stableRefusal("v0.2.0", other, listing, commitOf)).toContain(
    "v0.1.0 already publishes commit",
  );
});

test("a rerun for an already published version passes even after newer versions", () => {
  expect(
    stableRefusal(
      "v0.1.0",
      other,
      [[entry("v0.1.0"), entry("v0.2.0")]],
      commitOf,
    ),
  ).toBeNull();
  expect(
    stableRefusal(
      "v0.1.0",
      other,
      [[entry("v0.1.0", { draft: true }), entry("v0.2.0")]],
      commitOf,
    ),
  ).toContain("must be greater");
});

test("a published version whose tag cannot be resolved stops identification", () => {
  expect(
    stableRefusal("v0.3.0", commit, [[entry("v0.0.5")]], commitOf),
  ).toContain("cannot be resolved");
});

test("an invalid listing stops identification", () => {
  expect(() => stableRefusal("v0.1.0", commit, [null], commitOf)).toThrow(
    "invalid",
  );
  expect(() =>
    stableRefusal("v0.1.0", commit, [[{ tag_name: "v0.0.1" }]], commitOf),
  ).toThrow("invalid");
});
