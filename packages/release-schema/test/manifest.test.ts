import { expect, test } from "bun:test";
import {
  readManifest,
  releasePrograms,
  schemaFiles,
} from "../src/domain/manifest";

const digest = `sha256:${"a".repeat(64)}`;
const manifest = {
  commit: "b".repeat(40),
  timestamp: "2026-12-11T12:00:00Z",
  platform: "linux-x64" as const,
  schema: digest,
  files: Object.fromEntries(
    [...releasePrograms, ...schemaFiles].map((file) => [file, digest]),
  ),
};

test("accepts a complete manifest without treating it as authenticated", () => {
  expect(readManifest(manifest)).toEqual({ kind: "manifest", value: manifest });
  const extended = {
    ...manifest,
    files: { ...manifest.files, "extras/version.txt": digest },
  };
  expect(readManifest(extended)).toEqual({ kind: "manifest", value: extended });
});

test("refuses incomplete, malformed and unexpected manifest fields", () => {
  const { runner: _, ...missing } = manifest.files;
  for (const value of [
    null,
    { ...manifest, commit: "short" },
    { ...manifest, timestamp: "2026-02-31T12:00:00Z" },
    { ...manifest, platform: "linux-riscv64" },
    { ...manifest, schema: "sha256:invalid" },
    { ...manifest, files: missing },
    { ...manifest, files: { ...manifest.files, runner: "sha256:invalid" } },
    { ...manifest, files: { ...manifest.files, "../outside": digest } },
    { ...manifest, extra: true },
  ]) {
    expect(readManifest(value)).toEqual({ kind: "invalid" });
  }
});

test("the validated manifest does not share its mutable files map", () => {
  const input = { ...manifest, files: { ...manifest.files } };
  const parsed = readManifest(input);
  input.files.runner = "changed";
  expect(parsed.kind === "manifest" && parsed.value.files.runner).toBe(digest);
});

test("a stable build's manifest carries a valid version", () => {
  const stable = { version: "v0.1.0", ...manifest };
  expect(readManifest(stable)).toEqual({ kind: "manifest", value: stable });
  for (const version of ["0.1.0", "v0.1", "v0.1.0-beta.1", "", 1, null])
    expect(readManifest({ ...manifest, version })).toEqual({ kind: "invalid" });
});
