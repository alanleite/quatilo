import { expect, test } from "bun:test";
import { releasePrograms, schemaFiles } from "../src/domain/manifest";
import { readRelease } from "../src/domain/release";

const digest = `sha256:${"a".repeat(64)}`;
const commit = "b".repeat(40);
const timestamp = "2026-12-11T12:00:00Z";
const files = Object.fromEntries(
  [...releasePrograms, ...schemaFiles].map((name) => [name, digest]),
);
const release = {
  commit,
  timestamp,
  bundles: {
    "darwin-arm64": {
      archive: "quatilo-darwin-arm64.tar.gz",
      digest,
      manifest: {
        commit,
        timestamp,
        platform: "darwin-arm64" as const,
        schema: digest,
        files,
      },
    },
    "linux-x64": {
      archive: "quatilo-linux-x64.tar.gz",
      digest,
      manifest: {
        commit,
        timestamp,
        platform: "linux-x64" as const,
        schema: digest,
        files,
      },
    },
  },
};

test("reads a complete two-platform release without authenticating it", () => {
  expect(readRelease(release)).toEqual({ kind: "release", value: release });
});

test("reads a three-platform release only when the arm64 entry agrees", () => {
  const linux = release.bundles["linux-x64"];
  const arm = {
    ...linux,
    archive: "quatilo-linux-arm64.tar.gz",
    manifest: { ...linux.manifest, platform: "linux-arm64" as const },
  };
  const current = {
    ...release,
    bundles: { ...release.bundles, "linux-arm64": arm },
  };
  expect(readRelease(current)).toEqual({ kind: "release", value: current });
  expect(
    readRelease({
      ...current,
      bundles: {
        ...current.bundles,
        "linux-arm64": { ...arm, archive: linux.archive },
      },
    }),
  ).toEqual({ kind: "invalid" });
});

test("rejects incomplete, inconsistent and unsafe releases", () => {
  const mac = release.bundles["darwin-arm64"];
  const linux = release.bundles["linux-x64"];
  for (const value of [
    { ...release, bundles: { "linux-x64": linux } },
    { ...release, bundles: { ...release.bundles, "linux-arm64": linux } },
    { ...release, extra: true },
    {
      ...release,
      bundles: { ...release.bundles, "linux-x64": { ...linux, digest: "bad" } },
    },
    {
      ...release,
      bundles: {
        ...release.bundles,
        "linux-x64": { ...linux, archive: "../bad.tar.gz" },
      },
    },
    {
      ...release,
      bundles: {
        ...release.bundles,
        "linux-x64": { ...linux, archive: mac.archive },
      },
    },
    {
      ...release,
      bundles: {
        ...release.bundles,
        "linux-x64": {
          ...linux,
          manifest: { ...linux.manifest, commit: "c".repeat(40) },
        },
      },
    },
    {
      ...release,
      bundles: {
        ...release.bundles,
        "linux-x64": {
          ...linux,
          manifest: { ...linux.manifest, platform: "darwin-arm64" },
        },
      },
    },
    {
      ...release,
      bundles: {
        ...release.bundles,
        "linux-x64": {
          ...linux,
          manifest: { ...linux.manifest, schema: `sha256:${"c".repeat(64)}` },
        },
      },
    },
  ])
    expect(readRelease(value)).toEqual({ kind: "invalid" });
});

const versioned = (version: string) => ({
  version,
  ...release,
  bundles: {
    "darwin-arm64": {
      ...release.bundles["darwin-arm64"],
      manifest: { version, ...release.bundles["darwin-arm64"].manifest },
    },
    "linux-x64": {
      ...release.bundles["linux-x64"],
      manifest: { version, ...release.bundles["linux-x64"].manifest },
    },
  },
});

test("reads a stable release whose index and manifests carry the same version", () => {
  const stable = versioned("v0.1.0");
  expect(readRelease(stable)).toEqual({ kind: "release", value: stable });
});

test("rejects a version that is invalid or differs between the index and a manifest", () => {
  const stable = versioned("v0.1.0");
  const { version: _, ...macWithout } = stable.bundles["darwin-arm64"].manifest;
  for (const value of [
    versioned("v0.1"),
    versioned("v0.1.0-rc.1"),
    { ...stable, version: "v0.2.0" },
    { ...stable, version: 1 },
    {
      ...stable,
      bundles: {
        ...stable.bundles,
        "darwin-arm64": {
          ...stable.bundles["darwin-arm64"],
          manifest: macWithout,
        },
      },
    },
    {
      ...release,
      bundles: {
        ...release.bundles,
        "linux-x64": stable.bundles["linux-x64"],
      },
    },
  ])
    expect(readRelease(value)).toEqual({ kind: "invalid" });
});
