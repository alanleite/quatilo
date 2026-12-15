import { runtimeSourcesAsset, runtimeSourcesTag } from "./release-notices";

export type GitHub = (
  args: readonly string[],
) => Promise<Readonly<{ code: number; output: string }>>;

type Release = {
  id: number;
  tag_name: string;
  draft: boolean;
  assets: { name: string; state: string; digest: string | null }[];
};

const uploaded = (release: Release) =>
  release.assets.some(
    (asset) =>
      asset.name === runtimeSourcesAsset &&
      asset.state === "uploaded" &&
      /^sha256:[0-9a-f]{64}$/.test(asset.digest ?? ""),
  );

/**
 * Publishes the runtime source archive once per pinned Bun revision, as the
 * permanent release that every bundle's notices point to. `archive` builds
 * the file only when the release still needs it. Reruns resume a draft and
 * never replace a published asset.
 */
export async function publishRuntimeSources(
  gh: GitHub,
  repository: string,
  commit: string,
  archive: () => Promise<string>,
): Promise<"published" | "already-published"> {
  const endpoint = `repos/${repository}/releases`;
  const call = async (args: readonly string[], failure: string) => {
    const result = await gh(args);
    if (result.code !== 0) throw new Error(failure);
    return result.output;
  };
  const find = async (): Promise<Release | undefined> => {
    const matches = JSON.parse(
      await call(
        [
          "api",
          "--paginate",
          "--slurp",
          `${endpoint}?per_page=100`,
          "--header",
          "Cache-Control: no-cache",
        ],
        "cannot list releases",
      ),
    )
      .flat()
      .filter((release: Release) => release.tag_name === runtimeSourcesTag);
    if (matches.length > 1) throw new Error("ambiguous runtime sources tag");
    return matches[0];
  };
  let release = await find();
  if (release && !release.draft) {
    if (uploaded(release)) return "already-published";
    throw new Error(`${runtimeSourcesTag} is published without its archive`);
  }
  if (!release) {
    release = JSON.parse(
      await call(
        [
          "api",
          "--method",
          "POST",
          endpoint,
          "-f",
          `tag_name=${runtimeSourcesTag}`,
          "-f",
          `target_commitish=${commit}`,
          "-f",
          `name=${runtimeSourcesTag}`,
          "-f",
          "body=Corresponding source for the Bun runtime embedded in Quatilo release bundles.",
          "-F",
          "draft=true",
        ],
        "cannot create the runtime sources draft",
      ),
    ) as Release;
  }
  if (release.assets.some((asset) => asset.name === runtimeSourcesAsset)) {
    if (!uploaded(release))
      throw new Error(`${runtimeSourcesAsset} upload is incomplete`);
  } else {
    const path = await archive();
    await call(
      [
        "api",
        "--method",
        "POST",
        `https://uploads.github.com/${endpoint}/${release.id}/assets?name=${runtimeSourcesAsset}`,
        "--header",
        "Content-Type: application/gzip",
        "--input",
        path,
      ],
      `cannot upload ${runtimeSourcesAsset}`,
    );
  }
  await call(
    [
      "api",
      "--method",
      "PATCH",
      `${endpoint}/${release.id}`,
      "-F",
      "draft=false",
      "-f",
      "make_latest=false",
    ],
    "cannot publish the runtime sources",
  );
  const published = await find();
  if (!published || published.draft || !uploaded(published))
    throw new Error("published runtime sources did not verify");
  return "published";
}
