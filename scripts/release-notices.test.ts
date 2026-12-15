import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  bunRuntimeDigests,
  packageNotices,
  releaseNoticesProblems,
  writeReleaseNotices,
} from "./release-notices.ts";

test("collects full notices for each bundled package location, including nested versions", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-notices-"));
  try {
    const outer = "node_modules/dep";
    const nested = "node_modules/app/node_modules/dep";
    const inputs = [
      `${nested}/main.js`,
      `${outer}/main.js`,
      `${outer}/helpers/one.js`,
      "apps/studio/src/main.ts",
    ];
    for (const [directory, version] of [
      [outer, "1.0.0"],
      [nested, "2.0.0"],
    ]) {
      const location = join(root, directory);
      await mkdir(location, { recursive: true });
      await writeFile(
        join(location, "package.json"),
        JSON.stringify({ name: "dep", version, license: "MIT" }),
      );
      await writeFile(join(location, "LICENSE"), `License for ${version}\n`);
    }
    await writeFile(join(root, outer, "NOTICE"), "Upstream notice");
    expect(await packageNotices(root, inputs)).toEqual([
      "dep@1.0.0 (MIT)\n\nLICENSE\nLicense for 1.0.0\n\n\nNOTICE\nUpstream notice",
      "dep@2.0.0 (MIT)\n\nLICENSE\nLicense for 2.0.0\n",
    ]);
    await rm(join(root, nested, "LICENSE"));
    await expect(packageNotices(root, inputs)).rejects.toThrow(
      "no license text for dep@2.0.0",
    );
    await writeFile(
      join(root, nested, "package.json"),
      JSON.stringify({
        name: "dep",
        version: "2.0.0",
        license: "GPL-3.0-only",
      }),
    );
    await expect(packageNotices(root, inputs)).rejects.toThrow(
      "review license for dep@2.0.0: GPL-3.0-only",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("generated notices are complete and any gap blocks publication", async () => {
  const output = await mkdtemp(join(tmpdir(), "quatilo-notices-"));
  try {
    const root = resolve(import.meta.dir, "..");
    await writeReleaseNotices(
      root,
      output,
      [],
      "linux-x64",
      bunRuntimeDigests["linux-x64"],
    );
    const notices = await Bun.file(join(output, "THIRD_PARTY_NOTICES")).text();
    expect(releaseNoticesProblems(notices, "linux-x64")).toEqual([]);
    expect(releaseNoticesProblems(notices, "darwin-arm64")).toEqual([
      "runtime is not the audited darwin-arm64 Bun runtime",
    ]);
    const texts = [...notices.matchAll(/^\[(\d+)\]$/gm)];
    expect(texts.length).toBeGreaterThan(1000);
    expect(
      releaseNoticesProblems(
        notices.replace(`\n[${texts.at(-1)?.[1]}]\n`, "\n"),
        "linux-x64",
      ),
    ).toEqual([`missing license text [${texts.at(-1)?.[1]}]`]);
    expect(
      releaseNoticesProblems(
        `${notices}\nexample (MIT)\n  License declaration and source reference only.\n`,
        "linux-x64",
      ),
    ).toEqual(["a component cites no license text"]);
    expect(
      releaseNoticesProblems(
        notices.replace("/releases/tag/runtime-sources-", "/tree/"),
        "linux-x64",
      ),
    ).toEqual(["no corresponding source reference"]);
    await writeReleaseNotices(
      root,
      output,
      [],
      "linux-x64",
      `sha256:${"0".repeat(64)}`,
    );
    expect(
      releaseNoticesProblems(
        await Bun.file(join(output, "THIRD_PARTY_NOTICES")).text(),
        "linux-x64",
      ),
    ).toEqual(["runtime is not the audited linux-x64 Bun runtime"]);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});
