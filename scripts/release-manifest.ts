import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  isReleasePlatform,
  type Manifest,
  type Platform,
  stableVersionPattern,
} from "@quatilo/release-schema";
import { releasePrograms } from "./release-build.ts";
import { fingerprintTree } from "./release-fingerprint.ts";
import { releaseNoticeFiles } from "./release-notices.ts";
import { migrationFiles, schemaFiles } from "./schema-files.ts";

export async function releaseManifest(
  input: Readonly<{
    root: string;
    output: string;
    platform: Platform;
    commit: string;
    timestamp: string;
    /** The stable version of a tag build; absent for a test build. */
    version?: string;
  }>,
): Promise<Manifest> {
  if (!isReleasePlatform(input.platform))
    throw new Error("unsupported release platform");
  if (!/^[0-9a-f]{40}$/.test(input.commit))
    throw new Error("release commit must be a full lowercase SHA");
  if (input.version !== undefined && !stableVersionPattern.test(input.version))
    throw new Error("release version must be vMAJOR.MINOR.PATCH");
  const time = Date.parse(input.timestamp);
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(input.timestamp) ||
    !Number.isFinite(time) ||
    new Date(time).toISOString() !== input.timestamp.replace("Z", ".000Z")
  )
    throw new Error("release timestamp must be UTC");
  const entries = await Promise.all(
    [
      ...releasePrograms,
      ...schemaFiles,
      ...migrationFiles,
      ...releaseNoticeFiles,
    ].map(async (file) => {
      const bytes = await Bun.file(join(input.output, file)).arrayBuffer();
      const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
      return [file, `sha256:${hash}`] as const;
    }),
  );
  const schema = await fingerprintTree(input.root);
  if ((await fingerprintTree(input.output)) !== schema)
    throw new Error("bundle schema differs from the source schema");
  return {
    ...(input.version === undefined ? {} : { version: input.version }),
    commit: input.commit,
    timestamp: input.timestamp,
    platform: input.platform,
    schema,
    files: Object.fromEntries(entries),
  };
}

if (import.meta.main) {
  const [platform, output, commit, timestamp, version, ...extra] =
    process.argv.slice(2);
  if (
    !isReleasePlatform(platform) ||
    !output ||
    !commit ||
    !timestamp ||
    extra.length > 0
  ) {
    console.error(
      "usage: bun scripts/release-manifest.ts <platform> <bundle> <commit> <UTC timestamp> [<vX.Y.Z>]",
    );
    process.exit(2);
  }
  try {
    const directory = resolve(output);
    const manifest = await releaseManifest({
      root: resolve(import.meta.dir, ".."),
      output: directory,
      platform,
      commit,
      timestamp,
      ...(version ? { version } : {}),
    });
    await writeFile(
      join(directory, "manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      { flag: "wx" },
    );
  } catch (error) {
    console.error(`release manifest failed: ${(error as Error).message}`);
    process.exit(1);
  }
}
