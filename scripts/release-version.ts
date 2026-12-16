import { appendFile } from "node:fs/promises";
import {
  compareStableVersions,
  parseReleaseTag,
} from "@quatilo/release-schema";
import { readTagNotes } from "./release-notes";

export type ReleaseIdentity = Readonly<{
  /**
   * `candidate`: a build of `main`, proven and kept as Actions artifacts.
   * `stable`: a version tag, published as a GitHub release.
   * `rehearsal`: a dispatched dry run of a version, published nowhere.
   */
  mode: "candidate" | "stable" | "rehearsal";
  tag: string;
  /** The version, empty for a build of `main`. */
  version: string;
}>;

/**
 * What a workflow run does: prove a build of `main`, publish the version a
 * tag names, or rehearse a version given to a dispatched run on a branch.
 */
export function identifyRelease(
  ref: string,
  commit: string,
  rehearse = "",
): ReleaseIdentity {
  if (!/^[0-9a-f]{40}$/.test(commit))
    throw new Error("release commit must be a full lowercase SHA");
  if (rehearse) {
    if (parseReleaseTag(rehearse)?.kind !== "stable")
      throw new Error(
        `${rehearse} is not vMAJOR.MINOR.PATCH; refusing to rehearse`,
      );
    if (!ref.startsWith("refs/heads/"))
      throw new Error("a rehearsal runs on a branch, never on a tag");
    return { mode: "rehearsal", tag: rehearse, version: rehearse };
  }
  if (ref === "refs/heads/main")
    return { mode: "candidate", tag: `release-${commit}`, version: "" };
  const tag = ref.startsWith("refs/tags/")
    ? ref.slice("refs/tags/".length)
    : "";
  if (parseReleaseTag(tag)?.kind !== "stable")
    throw new Error(
      `${ref} is neither main nor a vMAJOR.MINOR.PATCH tag; refusing to publish`,
    );
  return { mode: "stable", tag, version: tag };
}

/**
 * Why a stable version cannot be published, or null: another published stable
 * version is not lower, or already names the same commit. A version already
 * published passes, so the publisher reports it as already published.
 */
export function stableRefusal(
  version: string,
  commit: string,
  pages: unknown,
  commitOf: (tag: string) => string | null,
): string | null {
  if (!Array.isArray(pages) || pages.some((page) => !Array.isArray(page)))
    throw new Error("invalid GitHub release listing");
  const entries = pages.flat();
  for (const entry of entries)
    if (
      typeof entry?.tag_name !== "string" ||
      typeof entry.draft !== "boolean" ||
      typeof entry.prerelease !== "boolean"
    )
      throw new Error("invalid GitHub release entry");
  if (
    entries.some(
      (entry) =>
        entry.tag_name === version && !entry.draft && !entry.prerelease,
    )
  )
    return null;
  for (const entry of entries) {
    if (
      entry.draft ||
      entry.prerelease ||
      entry.tag_name === version ||
      parseReleaseTag(entry.tag_name)?.kind !== "stable"
    )
      continue;
    const order = compareStableVersions(version, entry.tag_name);
    if (order === null || order <= 0)
      return `${version} must be greater than the published ${entry.tag_name}`;
    const published = commitOf(entry.tag_name);
    if (published === null)
      return `the commit of the published ${entry.tag_name} cannot be resolved; restore its tag before publishing another version`;
    if (published === commit)
      return `${entry.tag_name} already publishes commit ${commit}`;
  }
  return null;
}

if (import.meta.main) {
  try {
    const ref = process.env.GITHUB_REF ?? "";
    const commit = process.env.GITHUB_SHA ?? "";
    const output = process.env.GITHUB_OUTPUT;
    const repository = process.env.GITHUB_REPOSITORY ?? "";
    if (!output || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository))
      throw new Error("release identification requires the release workflow");
    const identity = identifyRelease(
      ref,
      commit,
      process.env.RELEASE_REHEARSAL ?? "",
    );
    if (identity.mode === "stable") {
      const tagged = (
        await Bun.$`git rev-parse ${`refs/tags/${identity.tag}^{commit}`}`.text()
      ).trim();
      if (tagged !== commit)
        throw new Error(`${identity.tag} does not point at ${commit}`);
      const onMain =
        await Bun.$`git merge-base --is-ancestor ${commit} refs/remotes/origin/main`
          .nothrow()
          .quiet();
      if (onMain.exitCode !== 0)
        throw new Error(`${identity.tag} points at a commit outside main`);
      await readTagNotes(repository, identity.tag);
    }
    if (identity.mode !== "candidate") {
      const listing =
        await Bun.$`gh api --paginate --slurp -H ${"Cache-Control: no-cache"} ${`repos/${repository}/releases?per_page=100`}`.text();
      const refusal = stableRefusal(
        identity.version,
        commit,
        JSON.parse(listing),
        (tag) => {
          const result = Bun.spawnSync([
            "git",
            "rev-parse",
            "--verify",
            "--quiet",
            `refs/tags/${tag}^{commit}`,
          ]);
          return result.exitCode === 0
            ? new TextDecoder().decode(result.stdout).trim()
            : null;
        },
      );
      if (refusal) throw new Error(refusal);
    }
    await appendFile(
      output,
      `mode=${identity.mode}\ntag=${identity.tag}\nversion=${identity.version}\n`,
    );
    console.log(`Release ${identity.tag} (${identity.mode})`);
  } catch (error) {
    console.error(
      `Release identification failed: ${Error.isError(error) ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}
