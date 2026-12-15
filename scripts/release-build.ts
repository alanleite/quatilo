import { constants } from "node:fs";
import { access, copyFile, mkdir, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  isReleasePlatform,
  type Platform,
  releasePlatforms,
  releasePrograms,
  stableVersionPattern,
} from "@quatilo/release-schema";
import {
  bunRevision,
  bunRuntimeDigests,
  writeReleaseNotices,
} from "./release-notices.ts";
import { migrationFiles, schemaFiles } from "./schema-files.ts";

export { releasePrograms } from "@quatilo/release-schema";

export function releaseBuildCommands(
  root: string,
  output: string,
  platform: Platform,
  runtime?: string,
  release: Readonly<{
    repository: string;
    private: boolean;
    /** What `quatilo --version` prints: the commit, its UTC time and, for a tag build, the version. */
    identity?: Readonly<{ version: string; commit: string; timestamp: string }>;
  }> = { repository: "alanleite/quatilo", private: false },
): readonly (readonly string[])[] {
  const target =
    platform === "linux-x64" ? "bun-linux-x64-baseline" : `bun-${platform}`;
  const webAsset = join(output, "quatilo-studio-web-bundle.json");
  const dashboardAsset = join(output, "quatilo-dashboard-page.html");
  const templateAsset = join(output, "quatilo-workspace-template.json");
  const assets = [
    ["studio-web", webAsset],
    ["dashboard", dashboardAsset],
    ["cli", templateAsset],
  ] as const;
  return [
    ...assets.map(([app, path]) => [
      "bun",
      "--no-env-file",
      join(root, "apps", app, "src/main.ts"),
      "build-assets",
      path,
      `${path}.metafile.json`,
    ]),
    [
      "bun",
      "build",
      "--compile",
      "--no-compile-autoload-dotenv",
      "--no-compile-autoload-bunfig",
      `--target=${target}`,
      ...(runtime === undefined
        ? []
        : [`--compile-executable-path=${runtime}`]),
      `--outfile=${join(output, "quatilo")}`,
      `--metafile=${join(output, "quatilo")}.metafile.json`,
      ...assets.map(([, path]) => `--asset=${path}`),
      "--define=QUATILO_BUNDLED=true",
      `--define=QUATILO_RELEASE_REPOSITORY=${JSON.stringify(release.repository)}`,
      `--define=QUATILO_PRIVATE_RELEASE=${release.private}`,
      ...(release.identity
        ? [
            `--define=QUATILO_VERSION=${JSON.stringify(release.identity.version)}`,
            `--define=QUATILO_COMMIT=${JSON.stringify(release.identity.commit)}`,
            `--define=QUATILO_TIMESTAMP=${JSON.stringify(release.identity.timestamp)}`,
          ]
        : []),
      join(root, "scripts/release-entry.ts"),
    ],
  ];
}

export function legacyLaunchers() {
  return releasePrograms
    .filter((name) => name !== "quatilo")
    .map((name) => {
      const command =
        name === "db-prepare" ? "db prepare" : `component ${name}`;
      return [
        name,
        `#!/bin/sh\nexec "\${0%/*}/quatilo" ${command} "$@"\n`,
      ] as const;
    });
}

if (import.meta.main) {
  const [platform, path, flag, localRuntime, ...extra] = process.argv.slice(2);
  if (
    !isReleasePlatform(platform) ||
    !path ||
    (flag !== undefined &&
      ((flag !== "--runtime" && flag !== "--upstream-runtime") ||
        !localRuntime)) ||
    extra.length > 0
  ) {
    console.error(
      `usage: bun scripts/release-build.ts <${releasePlatforms.join("|")}> <new-output-directory> [--runtime | --upstream-runtime <bun-executable>]`,
    );
    process.exit(2);
  }
  const root = resolve(import.meta.dir, "..");
  const output = resolve(path);
  const upstream = flag === "--upstream-runtime";
  try {
    if (Bun.revision !== bunRevision)
      throw new Error(`review the runtime notices for Bun ${Bun.version}`);
    const native = `${process.platform}-${process.arch}` === platform;
    if (!localRuntime && !native)
      throw new Error(
        `cross-building ${platform} requires --upstream-runtime or --runtime`,
      );
    const runtime = localRuntime ? resolve(localRuntime) : process.execPath;
    await access(runtime, constants.R_OK);
    const file = Bun.file(runtime);
    const header = new DataView(await file.slice(0, 20).arrayBuffer());
    const matchesPlatform =
      platform === "darwin-arm64"
        ? header.byteLength >= 8 &&
          header.getUint32(0, true) === 0xfeedfacf &&
          header.getUint32(4, true) === 0x0100000c
        : header.byteLength >= 20 &&
          header.getUint32(0) === 0x7f454c46 &&
          header.getUint8(4) === 2 &&
          header.getUint8(5) === 1 &&
          header.getUint16(18, true) ===
            (platform === "linux-arm64" ? 183 : 62);
    if (!matchesPlatform)
      throw new Error(`Bun runtime does not match ${platform}`);
    const hash = new Bun.CryptoHasher("sha256");
    for await (const chunk of file.stream()) hash.update(chunk);
    const digest = `sha256:${hash.digest("hex")}`;
    if ((!localRuntime || upstream) && digest !== bunRuntimeDigests[platform])
      throw new Error(
        `Bun runtime digest differs from the audited ${platform} release`,
      );
    await mkdir(output);
    for (const file of ["LICENSE", ...schemaFiles, ...migrationFiles]) {
      const path = join(output, file);
      await mkdir(dirname(path), { recursive: true });
      await copyFile(join(root, file), path);
    }
    const commit = process.env.QUATILO_RELEASE_COMMIT;
    const timestamp = process.env.QUATILO_RELEASE_TIMESTAMP ?? "";
    const version = process.env.QUATILO_RELEASE_VERSION ?? "";
    if (
      commit !== undefined &&
      (!/^[0-9a-f]{40}$/.test(commit) ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(timestamp) ||
        (version !== "" && !stableVersionPattern.test(version)))
    )
      throw new Error("release identity is invalid");
    const release = {
      repository: process.env.QUATILO_RELEASE_REPOSITORY ?? "alanleite/quatilo",
      private: process.env.QUATILO_PRIVATE_RELEASE === "true",
      ...(commit === undefined
        ? {}
        : { identity: { version, commit, timestamp } }),
    };
    const commands = releaseBuildCommands(
      root,
      output,
      platform,
      runtime,
      release,
    );
    for (const [, ...args] of commands) {
      const child = Bun.spawn([process.execPath, ...args], {
        cwd: root,
        stdout: "inherit",
        stderr: "inherit",
      });
      if ((await child.exited) !== 0) throw new Error(`Bun ${args[0]} failed`);
    }
    const metafiles = commands.map((command) => {
      const argument = command.find((part) => part.endsWith(".metafile.json"));
      if (!argument) throw new Error("release build must produce a metafile");
      return argument.replace(/^--metafile=/, "");
    });
    await writeReleaseNotices(root, output, metafiles, platform, digest);
    await Promise.all(metafiles.map((file) => unlink(file)));
    await unlink(join(output, "quatilo-studio-web-bundle.json"));
    await unlink(join(output, "quatilo-dashboard-page.html"));
    for (const [name, script] of legacyLaunchers())
      await writeFile(join(output, name), script, { flag: "wx", mode: 0o500 });
    await unlink(join(output, "quatilo-workspace-template.json"));
  } catch (error) {
    console.error(`release build failed: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}
