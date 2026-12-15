// Builds runtime-sources.tar.gz: the corresponding source of the Bun runtime
// embedded in every release executable, at the revisions the notices name.
// Usage: bun scripts/runtime-sources-archive.ts build <new-file.tar.gz>
//        bun scripts/runtime-sources-archive.ts publish   (release workflow)
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  bunRevision,
  runtimeSourcesAsset,
  tinyccRevision,
  webkitRevision,
} from "./release-notices";
import { publishRuntimeSources } from "./runtime-sources";

/**
 * The WebKit files Bun's local JavaScriptCore build reads: every source,
 * header and CMake input recorded by the macOS ARM64 and Linux x64 builds of
 * this revision lies under these paths.
 */
export const webkitSourcePaths = [
  "CMakeLists.txt",
  "Source/CMakeLists.txt",
  "Source/cmake",
  "Source/JavaScriptCore",
  "Source/WTF",
  "Source/bmalloc",
  "Source/ThirdParty/gmock",
  "Source/ThirdParty/gtest",
  "Source/ThirdParty/unifdef",
  "Tools/CMakeLists.txt",
  "Tools/Scripts",
  "Tools/TestWebKitAPI",
] as const;

/** Bun's MPL-2.0 crates, whose source accompanies the executables. */
export const mplCrates = [
  "cssparser",
  "cssparser-macros",
  "dtoa-short",
  "selectors",
] as const;

async function run(
  command: readonly string[],
  stdin?: ReadableStream<Uint8Array>,
): Promise<string> {
  const child = Bun.spawn([...command], {
    stdin: stdin ?? "ignore",
    stdout: "pipe",
    stderr: "inherit",
  });
  const [code, output] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
  ]);
  if (code !== 0) throw new Error(`${command.slice(0, 2).join(" ")} failed`);
  return output;
}

async function extract(
  repository: string,
  revision: string,
  work: string,
  target: string,
  paths: readonly string[] = [],
): Promise<void> {
  const clone = join(work, repository.replace("/", "-"));
  await run(["git", "init", "-q", clone]);
  await run([
    "git",
    "-C",
    clone,
    "fetch",
    "-q",
    "--depth=1",
    ...(paths.length ? ["--filter=blob:none"] : []),
    `https://github.com/${repository}.git`,
    revision,
  ]);
  const fetched = (
    await run(["git", "-C", clone, "rev-parse", "FETCH_HEAD"])
  ).trim();
  if (fetched !== revision)
    throw new Error(`${repository} resolved to ${fetched}`);
  if (paths.length) {
    // A sparse checkout fetches the selected blobs in one batch; cone mode
    // also keeps the files of each parent directory, such as CMakeLists.txt.
    await run([
      "git",
      "-C",
      clone,
      "sparse-checkout",
      "set",
      "--cone",
      ...paths.filter((path) => !path.endsWith("CMakeLists.txt")),
    ]);
    await run(["git", "-C", clone, "checkout", "-q", "--detach", revision]);
  }
  await mkdir(target, { recursive: true });
  const archive = Bun.spawn(
    ["git", "-C", clone, "archive", "--format=tar", revision, "--", ...paths],
    { stdout: "pipe", stderr: "inherit" },
  );
  await run(["tar", "-x", "-C", target], archive.stdout);
  if ((await archive.exited) !== 0)
    throw new Error(`git archive of ${repository} failed`);
}

export async function buildRuntimeSources(output: string): Promise<void> {
  const work = await mkdtemp(join(tmpdir(), "quatilo-runtime-sources-"));
  try {
    const root = join(work, "runtime-sources");
    await extract("oven-sh/bun", bunRevision, work, join(root, "bun"));
    await extract(
      "oven-sh/WebKit",
      webkitRevision,
      work,
      join(root, "webkit"),
      webkitSourcePaths,
    );
    await extract("oven-sh/tinycc", tinyccRevision, work, join(root, "tinycc"));
    const lock = Bun.TOML.parse(
      await Bun.file(join(root, "bun/Cargo.lock")).text(),
    ) as {
      package: { name: string; version: string; checksum?: string }[];
    };
    await mkdir(join(root, "crates"));
    const crates = lock.package.filter(
      (crate) =>
        crate.checksum && (mplCrates as readonly string[]).includes(crate.name),
    );
    if (new Set(crates.map((crate) => crate.name)).size !== mplCrates.length)
      throw new Error("Cargo.lock does not list every MPL-2.0 crate");
    for (const { name, version, checksum } of crates) {
      const response = await fetch(
        `https://static.crates.io/crates/${name}/${name}-${version}.crate`,
      );
      if (!response.ok) throw new Error(`cannot download ${name} ${version}`);
      const bytes = await response.bytes();
      if (
        new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== checksum
      )
        throw new Error(`${name} ${version} differs from Cargo.lock`);
      await writeFile(join(root, "crates", `${name}-${version}.crate`), bytes);
    }
    await writeFile(
      join(root, "SOURCES.md"),
      [
        "# Corresponding source of the Bun runtime in Quatilo release bundles",
        "",
        `- bun/: https://github.com/oven-sh/bun at ${bunRevision}, including the patches and build scripts that fetch Bun's other dependencies at pinned revisions.`,
        `- webkit/: https://github.com/oven-sh/WebKit at ${webkitRevision}, the files Bun's local JavaScriptCore build reads (${webkitSourcePaths.join(", ")}).`,
        `- tinycc/: https://github.com/oven-sh/tinycc at ${tinyccRevision}, before Bun's bun/patches/tinycc/tcc.h.patch.`,
        `- crates/: the MPL-2.0 crates of bun/Cargo.lock, checked against its checksums (${crates.map((crate) => `${crate.name} ${crate.version}`).join(", ")}).`,
        "",
        "The Quatilo source of a release is the commit named in its release.json.",
        "docs/architecture/distribution.md in that commit describes how to rebuild Bun",
        "with modified libraries and build Quatilo's executables with it.",
        "",
      ].join("\n"),
    );
    await run(["tar", "-czf", output, "-C", work, "runtime-sources"]);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [command, path, ...extra] = process.argv.slice(2);
  try {
    if (command === "build" && path && !extra.length) {
      const output = resolve(path);
      if (await Bun.file(output).exists())
        throw new Error(`${output} already exists`);
      await buildRuntimeSources(output);
    } else if (command === "publish" && !path) {
      const repository = process.env.GITHUB_REPOSITORY;
      const commit = process.env.GITHUB_SHA;
      if (
        !/^refs\/(heads\/main|tags\/v\d+\.\d+\.\d+)$/.test(
          process.env.GITHUB_REF ?? "",
        ) ||
        !repository ||
        !commit ||
        !process.env.GH_TOKEN
      )
        throw new Error(
          "publication requires the release workflow on main or a version tag",
        );
      const work = await mkdtemp(join(tmpdir(), "quatilo-runtime-archive-"));
      try {
        const result = await publishRuntimeSources(
          async (args) => {
            const child = Bun.spawn(["gh", ...args], {
              stdin: "ignore",
              stdout: "pipe",
              stderr: "inherit",
            });
            const [code, output] = await Promise.all([
              child.exited,
              new Response(child.stdout).text(),
            ]);
            return { code, output };
          },
          repository,
          commit,
          async () => {
            const output = join(work, runtimeSourcesAsset);
            await buildRuntimeSources(output);
            return output;
          },
        );
        console.log(`Runtime sources: ${result}`);
      } finally {
        await rm(work, { recursive: true, force: true });
      }
    } else {
      console.error(
        "usage: bun scripts/runtime-sources-archive.ts build <new-file.tar.gz> | publish",
      );
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(
      `runtime sources failed: ${Error.isError(error) ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}
