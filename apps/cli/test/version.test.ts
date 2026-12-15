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

test("recognizes stable versions and test build tags", () => {
  for (const tag of ["v0.1.0", "v10.20.30", `release-${a}`])
    expect(isReleaseTag(tag)).toBe(true);
  for (const tag of ["v0.1", "v0.1.0-beta", "v00.1.0", "release-abc", "latest"])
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

const stable = { kind: "channel", channel: "stable" } as const;
const testing = { kind: "channel", channel: "test" } as const;

test("the stable channel keeps only versions that are not pre-releases", () => {
  expect(inSelection(stable, "v0.1.0", false)).toBe(true);
  expect(inSelection(stable, "v0.1.0", true)).toBe(false);
  expect(inSelection(stable, `release-${a}`, false)).toBe(false);
  expect(inSelection(stable, "nightly", false)).toBe(false);
});

test("the test channel keeps test builds, pre-release or not, and no versions", () => {
  expect(inSelection(testing, `release-${a}`, true)).toBe(true);
  expect(inSelection(testing, `release-${a}`, false)).toBe(true);
  expect(inSelection(testing, "v0.1.0", false)).toBe(false);
});

test("an exact tag keeps only that release, never a pre-release version", () => {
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
  expect(inSelection({ kind: "tag", tag: build }, build, true)).toBe(true);
});

test("stable versions are ordered by version, test builds by publication", () => {
  const releases = [
    { id: 1, tag: "v0.9.0", created: late },
    { id: 2, tag: "v0.10.0", created: early },
    { id: 3, tag: "v0.2.0", created: late },
  ];
  expect(newestFirst(stable, releases).map((r) => r.tag)).toEqual([
    "v0.10.0",
    "v0.9.0",
    "v0.2.0",
  ]);
  const builds = [
    { id: 4, tag: `release-${a}`, created: early },
    { id: 6, tag: `release-${b}`, created: late },
    { id: 5, tag: `release-${"c".repeat(40)}`, created: late },
  ];
  expect(newestFirst(testing, builds).map((r) => r.id)).toEqual([6, 5, 4]);
  expect(builds.map((r) => r.id)).toEqual([4, 6, 5]);
});

test("upgrade follows the recorded channel unless told otherwise", () => {
  expect(upgradeSelection({}, undefined)).toEqual(stable);
  expect(upgradeSelection({}, "test")).toEqual(testing);
  expect(upgradeSelection({ channel: "stable" }, "test")).toEqual(stable);
  expect(upgradeSelection({ channel: "test" }, undefined)).toEqual(testing);
  expect(upgradeSelection({ version: "v0.1.0" }, "test")).toEqual({
    kind: "tag",
    tag: "v0.1.0",
  });
});
