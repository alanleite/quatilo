import { expect, test } from "bun:test";
import {
  compareStableVersions,
  inSelection,
  isReleaseTag,
  newestFirst,
  releaseDirection,
  releaseLabel,
  upgradeSelection,
  versionLine,
} from "../src/domain/version";

const [a, b] = ["a", "b"].map((digit) => digit.repeat(40));
const early = "2026-12-01T10:00:00Z";
const late = "2026-12-15T10:00:00Z";

test("recognizes stable versions only", () => {
  for (const tag of ["v0.1.0", "v10.20.30"])
    expect(isReleaseTag(tag)).toBe(true);
  for (const tag of [
    "v0.1",
    "v0.1.0-beta",
    "v00.1.0",
    "release-abc",
    `release-${a}`,
    "latest",
  ])
    expect(isReleaseTag(tag)).toBe(false);
  expect(compareStableVersions("v0.10.0", "v0.2.0")).toBeGreaterThan(0);
  expect(compareStableVersions("v0.2.0", "release-x")).toBeNull();
});

test("orders by version when both have one, otherwise by the commit's time", () => {
  expect(
    releaseDirection(
      { version: "v0.1.0", commit: a, timestamp: late },
      { version: "v0.2.0", commit: b, timestamp: early },
    ),
  ).toBe("newer");
  expect(
    releaseDirection(
      { version: "v0.2.0", commit: a, timestamp: early },
      { version: "v0.1.0", commit: b, timestamp: late },
    ),
  ).toBe("older");
  expect(
    releaseDirection(
      { version: "v0.1.0", commit: a, timestamp: early },
      { version: "v0.1.0", commit: b, timestamp: late },
    ),
  ).toBe("older");
  expect(
    releaseDirection(
      { version: null, commit: a, timestamp: early },
      { version: "v0.1.0", commit: b, timestamp: late },
    ),
  ).toBe("newer");
  expect(
    releaseDirection(
      { version: null, commit: a, timestamp: late },
      { version: "v0.1.0", commit: b, timestamp: early },
    ),
  ).toBe("older");
  expect(
    releaseDirection(
      { version: "v0.1.0", commit: a, timestamp: early },
      { version: null, commit: b, timestamp: early },
    ),
  ).toBe("newer");
});

test("the installed commit is the same release whatever its label", () => {
  expect(
    releaseDirection(
      { version: null, commit: a, timestamp: early },
      { version: "v0.1.0", commit: a, timestamp: early },
    ),
  ).toBe("same");
});

test("prints the running version, commit and build time", () => {
  expect(
    versionLine({
      kind: "release",
      version: "v0.1.0",
      commit: a,
      timestamp: late,
    }),
  ).toBe(`quatilo v0.1.0 (commit ${a}, ${late})`);
  expect(
    versionLine({ kind: "release", version: null, commit: a, timestamp: late }),
  ).toBe(`quatilo release-${a} (commit ${a}, ${late})`);
  expect(versionLine({ kind: "source" })).toBe(
    "quatilo development build (source checkout)",
  );
  expect(releaseLabel({ version: null, commit: b })).toBe(`release-${b}`);
});

const newest = { kind: "newest" } as const;

test("the newest selection keeps only versions that are not pre-releases", () => {
  expect(inSelection(newest, "v0.1.0", false)).toBe(true);
  expect(inSelection(newest, "v0.1.0", true)).toBe(false);
  expect(inSelection(newest, `release-${a}`, false)).toBe(false);
  expect(inSelection(newest, `release-${a}`, true)).toBe(false);
  expect(inSelection(newest, "nightly", false)).toBe(false);
});

test("an exact tag keeps only that version, never a pre-release", () => {
  expect(inSelection({ kind: "tag", tag: "v0.1.0" }, "v0.1.0", false)).toBe(
    true,
  );
  expect(inSelection({ kind: "tag", tag: "v0.1.0" }, "v0.1.0", true)).toBe(
    false,
  );
  expect(inSelection({ kind: "tag", tag: "v0.1.0" }, "v0.2.0", false)).toBe(
    false,
  );
  const build = `release-${a}`;
  expect(inSelection({ kind: "tag", tag: build }, build, false)).toBe(false);
});

test("versions are ordered by version, then by release id", () => {
  const releases = [
    { id: 1, tag: "v0.9.0", created: late },
    { id: 2, tag: "v0.10.0", created: early },
    { id: 3, tag: "v0.2.0", created: late },
    { id: 4, tag: "v0.9.0", created: early },
  ];
  expect(newestFirst(releases).map((r) => r.id)).toEqual([2, 4, 1, 3]);
  expect(releases.map((r) => r.id)).toEqual([1, 2, 3, 4]);
});

test("upgrade takes the highest version unless told an exact one", () => {
  expect(upgradeSelection({})).toEqual(newest);
  expect(upgradeSelection({ version: "v0.1.0" })).toEqual({
    kind: "tag",
    tag: "v0.1.0",
  });
});
