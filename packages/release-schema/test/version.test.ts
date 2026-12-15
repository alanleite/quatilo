import { expect, test } from "bun:test";
import {
  attestationRef,
  compareStableVersions,
  parseReleaseTag,
  releaseTag,
} from "../src/domain/version";

const commit = "a".repeat(40);

test("parses stable versions and test builds, and nothing else", () => {
  expect(parseReleaseTag("v0.1.0")).toEqual({
    kind: "stable",
    tag: "v0.1.0",
    parts: [0, 1, 0],
  });
  expect(parseReleaseTag("v12.0.999999999")?.kind).toBe("stable");
  expect(parseReleaseTag(`release-${commit}`)).toEqual({
    kind: "test",
    tag: `release-${commit}`,
    commit,
  });
  for (const tag of [
    "0.1.0",
    "v1.0",
    "v01.0.0",
    "v0.1.0-rc.1",
    "v0.1.0+build",
    "v1.2.3.4",
    "v1234567890.0.0",
    "V0.1.0",
    `release-${"A".repeat(40)}`,
    `release-${commit.slice(1)}`,
    "",
    7,
  ])
    expect(parseReleaseTag(tag)).toBeNull();
});

test("compares versions numerically by major, minor and patch", () => {
  expect(compareStableVersions("v0.10.0", "v0.9.9")).toBeGreaterThan(0);
  expect(compareStableVersions("v1.0.0", "v0.99.99")).toBeGreaterThan(0);
  expect(compareStableVersions("v0.1.1", "v0.1.2")).toBeLessThan(0);
  expect(compareStableVersions("v0.1.0", "v0.1.0")).toBe(0);
  expect(compareStableVersions("v0.1.0", `release-${commit}`)).toBeNull();
});

test("names the tag and the provenance ref of a release", () => {
  expect(releaseTag({ version: "v0.1.0", commit })).toBe("v0.1.0");
  expect(releaseTag({ commit })).toBe(`release-${commit}`);
  expect(attestationRef("v0.1.0")).toBe("refs/tags/v0.1.0");
  expect(attestationRef(undefined)).toBe("refs/heads/main");
  expect(attestationRef(null)).toBe("refs/heads/main");
});
