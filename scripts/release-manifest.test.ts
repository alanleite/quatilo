import { expect, test } from "bun:test";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { readManifest } from "@quatilo/release-schema";
import { releaseManifest } from "./release-manifest.ts";
import { releaseNoticeFiles } from "./release-notices.ts";
import { migrationFiles, schemaFiles } from "./schema-files.ts";

test("manifest covers every executable and the installed SQL fingerprint", async () => {
  const root = mkdtempSync(join(tmpdir(), "quatilo-release-"));
  try {
    for (const file of schemaFiles) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), file);
    }
    const output = join(root, "bundle");
    mkdirSync(output);
    for (const file of schemaFiles) {
      mkdirSync(dirname(join(output, file)), { recursive: true });
      copyFileSync(join(root, file), join(output, file));
    }
    for (const file of migrationFiles) {
      mkdirSync(dirname(join(output, file)), { recursive: true });
      writeFileSync(join(output, file), file);
    }
    for (const file of [
      "quatilo",
      "studio",
      "orchestrator",
      "runner",
      "studio-web",
      "dashboard",
      "db-prepare",
      ...releaseNoticeFiles,
    ])
      writeFileSync(join(output, file), file);
    const manifest = await releaseManifest({
      root,
      output,
      platform: "linux-x64",
      commit: "a".repeat(40),
      timestamp: "2026-12-11T12:00:00Z",
    });
    expect(manifest.platform).toBe("linux-x64");
    expect(readManifest(manifest)).toEqual({
      kind: "manifest",
      value: manifest,
    });
    expect(Object.keys(manifest.files)).toEqual([
      "quatilo",
      "studio",
      "orchestrator",
      "runner",
      "studio-web",
      "dashboard",
      "db-prepare",
      ...schemaFiles,
      ...migrationFiles,
      ...releaseNoticeFiles,
    ]);
    expect(manifest.schema).toStartWith("sha256:");
    expect(manifest.files.runner).toStartWith("sha256:");
    expect(manifest.files.THIRD_PARTY_NOTICES).toStartWith("sha256:");
    expect(manifest).not.toHaveProperty("version");
    const stable = await releaseManifest({
      root,
      output,
      platform: "linux-x64",
      commit: "a".repeat(40),
      timestamp: "2026-12-11T12:00:00Z",
      version: "v0.1.0",
    });
    expect(stable).toEqual({ version: "v0.1.0", ...manifest });
    expect(readManifest(stable)).toEqual({ kind: "manifest", value: stable });
    writeFileSync(join(output, schemaFiles[0]), "changed");
    await expect(
      releaseManifest({
        root,
        output,
        platform: "linux-x64",
        commit: "a".repeat(40),
        timestamp: "2026-12-11T12:00:00Z",
      }),
    ).rejects.toThrow("schema");
    copyFileSync(join(root, schemaFiles[0]), join(output, schemaFiles[0]));
    rmSync(join(output, "THIRD_PARTY_NOTICES"));
    await expect(
      releaseManifest({
        root,
        output,
        platform: "linux-x64",
        commit: "a".repeat(40),
        timestamp: "2026-12-11T12:00:00Z",
      }),
    ).rejects.toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("manifest rejects invalid commit and timestamp before reading files", async () => {
  const input = {
    root: "/missing",
    output: "/missing",
    platform: "linux-x64" as const,
    commit: "a".repeat(40),
    timestamp: "2026-12-11T12:00:00Z",
  };
  await expect(releaseManifest({ ...input, commit: "abc" })).rejects.toThrow(
    "commit",
  );
  await expect(
    releaseManifest({ ...input, timestamp: "2026-02-31T12:00:00Z" }),
  ).rejects.toThrow("timestamp");
  await expect(
    releaseManifest({ ...input, platform: "invalid" as "linux-x64" }),
  ).rejects.toThrow("platform");
  for (const version of ["0.1.0", "v0.1", "v0.1.0-rc.1"])
    await expect(releaseManifest({ ...input, version })).rejects.toThrow(
      "version",
    );
});

test("manifest command never replaces an existing manifest", () => {
  const output = mkdtempSync(join(tmpdir(), "quatilo-release-manifest-"));
  try {
    for (const file of [
      "quatilo",
      "studio",
      "orchestrator",
      "runner",
      "studio-web",
      "dashboard",
      "db-prepare",
      ...releaseNoticeFiles,
    ])
      writeFileSync(join(output, file), file);
    for (const file of schemaFiles) {
      mkdirSync(dirname(join(output, file)), { recursive: true });
      copyFileSync(resolve(import.meta.dir, "..", file), join(output, file));
    }
    for (const file of migrationFiles) {
      mkdirSync(dirname(join(output, file)), { recursive: true });
      copyFileSync(resolve(import.meta.dir, "..", file), join(output, file));
    }
    const command = [
      "bun",
      "scripts/release-manifest.ts",
      "linux-x64",
      output,
      "a".repeat(40),
      "2026-12-11T12:00:00Z",
    ];
    const options = { cwd: resolve(import.meta.dir, "..") };
    expect(Bun.spawnSync(command, options).exitCode).toBe(0);
    expect(Bun.spawnSync(command, options).exitCode).toBe(1);
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});
