import { expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  fingerprint,
  releasePrograms,
  schemaFiles,
} from "@quatilo/release-schema";
import { createCandidateValidator } from "../../src/adapters/candidate-validation";
import { files } from "../../src/adapters/files";
import { createInstallation } from "../../src/adapters/installation";
import { createReleaseStager } from "../../src/adapters/release-stager";
import { upgrade } from "../../src/app/upgrade";
import { createFakeReleaseSource } from "../../src/testing/release-source.fake";

for (const { candidateHealthy, force } of [
  { candidateHealthy: true, force: false },
  { candidateHealthy: false, force: false },
  { candidateHealthy: false, force: true },
]) {
  test(`disposable bundled installation ${candidateHealthy ? "upgrades" : "rolls back"} with ${force ? "force" : "drain"} and a service stand-in`, async () => {
    const folder = await mkdtemp(join(tmpdir(), "quatilo-upgrade-e2e-"));
    try {
      const root = join(folder, "installation");
      const versions = join(folder, "versions");
      const previous = join(versions, "previous");
      const data = join(folder, "data");
      const workspace = join(folder, "workspace");
      for (const path of [root, versions, previous, data, workspace])
        await mkdir(path, { mode: 0o700 });
      const oldPath = await realpath(previous);
      await symlink(oldPath, join(root, "current"));
      await writeFile(join(workspace, "catalog.yaml"), "preserve: workspace\n");
      await writeFile(join(data, "credentials"), "preserve: credentials\n");
      const runnerConfig = join(data, "runner.json");
      await writeFile(runnerConfig, "{}");
      const entries: Record<string, string> = Object.fromEntries([
        ...releasePrograms.map((name) => [name, "#!/bin/sh\nexit 0\n"]),
        ...schemaFiles.map((name) => [name, name]),
      ]);
      const archive = await new Bun.Archive(entries, {
        compress: "gzip",
      }).bytes();
      const digest = (bytes: string | Uint8Array) =>
        `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;
      const schema = fingerprint(
        schemaFiles.map((file) => ({ file, text: file })),
      );
      const commit = "a".repeat(40);
      const timestamp = "2026-12-11T12:00:00Z";
      const hashes = Object.fromEntries(
        Object.entries(entries).map(([name, value]) => [name, digest(value)]),
      );
      const bundle = (platform: "darwin-arm64" | "linux-x64") => ({
        archive: `quatilo-${platform}.tar.gz`,
        digest: digest(archive),
        manifest: { commit, timestamp, platform, schema, files: hashes },
      });
      const index = new TextEncoder().encode(
        JSON.stringify({
          commit,
          timestamp,
          bundles: {
            "darwin-arm64": bundle("darwin-arm64"),
            "linux-x64": bundle("linux-x64"),
          },
        }),
      );
      const stager = createReleaseStager({
        verify: async ({ evidence }) =>
          evidence.length === 1 && evidence[0] === 42 ? "verified" : "refused",
      });
      const calls: string[] = [];
      let healthChecks = 0;
      const installation = createInstallation({
        root,
        versions,
        identify: async (path) => ({
          path,
          schema,
          commit: null,
          version: null,
          timestamp,
        }),
        validate: createCandidateValidator({
          workspace,
          services: ["runner", "studio"],
          runnerConfig,
        }),
        stopRunner: async ({ rollback, force }) => {
          calls.push(
            `${rollback ? "rollback" : "upgrade"}:${force ? "force" : "drain"}`,
          );
          return "stopped";
        },
        stopServices: async () => true,
        migrate: async () => "ready",
        databaseMatches: async () => true,
        start: async () => true,
        healthy: async () => (healthChecks++ === 0 ? candidateHealthy : true),
      });
      const release = {
        root: versions,
        index,
        evidence: new Uint8Array([42]),
        archive,
        repository: "synthetic/quatilo",
        commit,
        platform: "linux-x64" as const,
      };
      const result = await upgrade(
        {
          files,
          source: createFakeReleaseSource(release),
          stager,
          installation,
        },
        {
          data,
          force,
          fenceToken: "b".repeat(64),
          release: {
            ...release,
            selection: { kind: "channel", channel: "stable" },
          },
        },
      );
      if (candidateHealthy) {
        expect(result).toEqual({ kind: "upgraded", commit });
        expect(await realpath(join(root, "current"))).not.toBe(oldPath);
        expect(calls).toEqual(["upgrade:drain"]);
      } else {
        expect(result).toEqual({
          kind: "restored",
          reason: "candidate health failed",
        });
        expect(await realpath(join(root, "current"))).toBe(oldPath);
        expect(calls).toEqual([
          `upgrade:${force ? "force" : "drain"}`,
          `rollback:${force ? "force" : "drain"}`,
        ]);
      }
      expect(await readFile(join(workspace, "catalog.yaml"), "utf8")).toBe(
        "preserve: workspace\n",
      );
      expect(await readFile(join(data, "credentials"), "utf8")).toBe(
        "preserve: credentials\n",
      );
      expect(await readFile(runnerConfig, "utf8")).toBe("{}");
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
}
