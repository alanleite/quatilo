import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

export const releaseNoticeFiles = ["LICENSE", "THIRD_PARTY_NOTICES"] as const;
export const bunRevision = "a7733435cf40429e3b35c36072769df2052b80f1";
export const bunRuntimeDigests = {
  "darwin-arm64":
    "sha256:e2984124f1514e1e6bbda20adedbf07a02c443c6a5828853a15c7c7abf78e19f",
  "linux-x64":
    "sha256:f05d28a3862f4b84395c7fa32480b835dd47482e80b7e7a49a115227f0c06083",
  "linux-arm64":
    "sha256:04778f1f42399a69d086853e9c7af4acf574b2f21a43d0dc673853d8b84a2923",
} as const;
export const webkitRevision = "d6375c72affe0f70222cdcb45012b10f0bf3a9d5";
export const tinyccRevision = "05f0fafaa3be31e31d7b4b5c17dc60f62c991171";
export const runtimeSourcesTag = `runtime-sources-${bunRevision}`;
export const runtimeSourcesAsset = "runtime-sources.tar.gz";

export const runtimeNoticeFiles = [
  "Bun-1.4.5.txt",
  "MIT.txt",
  "Bun-FormatStackTraceForJS.txt",
  "WebKit-LICENSE-APPLE.txt",
  "WebKit-LICENSE-LGPL-2.txt",
  "WebKit-LICENSE-LGPL-2.1.txt",
  "Bun-native-dependencies-1.4.5.txt",
];
const incomplete = "License declaration and source reference only";
const replacement = "Local replacement runtime:";

const auditedPackageLicenses = ["BSD-2-Clause", "MIT", "OFL-1.1", "Unlicense"];

const noticeFile = /^(?:unlicense|licen[cs]e|copying|notice)(?:$|[._-])/i;
const packagePath = /^((?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+)\//;

async function noticeText(path: string): Promise<string> {
  const text = await Bun.file(path).text();
  if (text.trim() === "") throw new Error(`empty license or notice: ${path}`);
  return text;
}

async function packageNotice(directory: string): Promise<string> {
  const pkg: {
    name: string;
    version: string;
    license: string;
  } = await Bun.file(join(directory, "package.json")).json();
  if (!auditedPackageLicenses.includes(pkg.license))
    throw new Error(
      `review license for ${pkg.name}@${pkg.version}: ${pkg.license ?? "not declared"}`,
    );
  const files = (await readdir(directory, { withFileTypes: true }))
    .filter((file) => file.isFile() && noticeFile.test(file.name))
    .map((file) => file.name)
    .sort();
  if (!files.some((file) => !/^notice/i.test(file)))
    throw new Error(`no license text for ${pkg.name}@${pkg.version}`);
  const sections = await Promise.all(
    files.map(
      async (file) => `${file}\n${await noticeText(join(directory, file))}`,
    ),
  );
  return [`${pkg.name}@${pkg.version} (${pkg.license})`, ...sections].join(
    "\n\n",
  );
}

export async function packageNotices(
  root: string,
  inputs: readonly string[],
): Promise<string[]> {
  const directories = new Set<string>();
  for (const input of inputs) {
    const directory = packagePath.exec(input)?.[1];
    if (directory) directories.add(resolve(root, directory));
  }
  return [
    ...new Set(await Promise.all([...directories].map(packageNotice))),
  ].sort();
}

export async function writeReleaseNotices(
  root: string,
  output: string,
  metafiles: readonly string[],
  platform: keyof typeof bunRuntimeDigests,
  digest: string,
): Promise<void> {
  const inputs = await Promise.all(
    metafiles.map(async (file) => {
      const {
        outputs,
      }: {
        outputs: Record<
          string,
          { inputs: Record<string, { bytesInOutput: number }> }
        >;
      } = await Bun.file(file).json();
      return Object.values(outputs).flatMap(({ inputs }) =>
        Object.entries(inputs)
          .filter(([, input]) => input.bytesInOutput > 0)
          .map(([path]) => path),
      );
    }),
  );
  const fonts = [
    "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
    "@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2",
  ].map((file) =>
    Bun.resolveSync(file, join(root, "apps/dashboard/src/adapters")),
  );
  const sections = await packageNotices(root, [...inputs.flat(), ...fonts]);
  const runtime = join(root, "scripts/release-licenses");
  const runtimeNotices = await Promise.all(
    runtimeNoticeFiles.map(
      async (file) => `${file}\n${await noticeText(join(runtime, file))}`,
    ),
  );
  const geist = await noticeText(
    join(root, "apps/studio-web/src/adapters/page/fonts/LICENSE"),
  );
  await Bun.write(
    join(output, "THIRD_PARTY_NOTICES"),
    [
      "Third-party notices for the Quatilo release bundle",
      `Bun 1.4.5 source and runtime credits: https://github.com/oven-sh/bun/tree/${bunRevision}`,
      `Upstream ${platform} runtime executable: ${bunRuntimeDigests[platform]}`,
      `Runtime input executable: ${digest}`,
      ...(digest === bunRuntimeDigests[platform]
        ? []
        : [
            `${replacement} this inventory describes the upstream build. The replacement's changes and additional notices are not part of this inventory.`,
          ]),
      "Bun is MIT-licensed by its contributors, published by Oven (oven-sh). Its license document and source tree name no project-wide copyright holder, so MIT.txt reproduces the standard MIT terms from SPDX v3.27.0 with the SPDX placeholder fields. The copyright notices Bun's source files carry are in Bun-native-dependencies-1.4.5.txt under Bun in-tree source notices; Bun-FormatStackTraceForJS.txt preserves the notice from Bun's native stack trace binding.",
      `WebKit source used by Bun: https://github.com/oven-sh/WebKit/tree/${webkitRevision}`,
      `TinyCC source used by Bun: https://github.com/oven-sh/tinycc/tree/${tinyccRevision} (Bun applies its patches/tinycc/tcc.h.patch).`,
      `Corresponding source: the ${runtimeSourcesTag} release of the repository that publishes this bundle, such as https://github.com/alanleite/quatilo/releases/tag/${runtimeSourcesTag}, holds ${runtimeSourcesAsset} with Bun, the WebKit (JavaScriptCore) sources its build compiles, TinyCC and Bun's MPL-2.0 crates at these revisions. The Quatilo source is the commit named in release.json.`,
      "This bundle embeds LGPL-covered libraries. The notices and instructions for obtaining corresponding source and rebuilding with modified versions accompany the release. See docs/architecture/distribution.md in the Quatilo source revision identified by release.json. The LGPL permits modifying these libraries and reverse engineering the combined work for debugging those modifications.",
      ...runtimeNotices,
      "Geist (vendored Studio web font; SIL Open Font License 1.1)",
      geist,
      ...sections,
      "",
    ].join("\n\n"),
  );
}

/** What keeps a bundle's notices from being publishable; empty when complete. */
export function releaseNoticesProblems(
  notices: string,
  platform: keyof typeof bunRuntimeDigests,
): string[] {
  const problems: string[] = [];
  if (!notices.startsWith("Third-party notices for the Quatilo release bundle"))
    problems.push("not generated by the release build");
  if (
    !notices.includes(
      `Runtime input executable: ${bunRuntimeDigests[platform]}\n`,
    ) ||
    notices.includes(replacement)
  )
    problems.push(`runtime is not the audited ${platform} Bun runtime`);
  if (!notices.includes(`/releases/tag/${runtimeSourcesTag},`))
    problems.push("no corresponding source reference");
  for (const file of runtimeNoticeFiles)
    if (!notices.includes(`\n\n${file}\n`)) problems.push(`missing ${file}`);
  if (notices.includes(incomplete))
    problems.push("a component cites no license text");
  const texts = new Set(
    [...notices.matchAll(/^\[(\d+)\]$/gm)].map((match) => match[1]),
  );
  const missing = [...notices.matchAll(/^ {2}\[(\d+)\] /gm)].filter(
    (match) => !texts.has(match[1]),
  );
  if (missing.length) problems.push(`missing license text [${missing[0][1]}]`);
  return problems;
}
