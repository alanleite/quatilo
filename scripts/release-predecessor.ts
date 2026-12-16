import {
  compareStableVersions,
  parseReleaseTag,
} from "@quatilo/release-schema";

/**
 * The published version a candidate's upgrade proof starts from: for a
 * version, the highest published version below it; for a build of `main`
 * (`release-<commit>`), the highest published version of another commit
 * (`stableCommits`, tag to commit). Builds of `main` published as test
 * releases in the past are never a predecessor. Null only when `allowFirst`
 * and no version is published.
 */
export function releasePredecessor(
  candidate: string,
  pages: unknown,
  allowFirst = false,
  stableCommits: Readonly<Record<string, string>> = {},
): string | null {
  const target = parseReleaseTag(candidate);
  if (!target) throw new Error(`invalid release tag ${candidate}`);
  if (!Array.isArray(pages) || pages.some((page) => !Array.isArray(page)))
    throw new Error("invalid GitHub release listing");
  const published = new Set<string>();
  for (const entry of pages.flat()) {
    if (
      typeof entry?.tag_name !== "string" ||
      typeof entry.draft !== "boolean" ||
      typeof entry.prerelease !== "boolean"
    )
      throw new Error("invalid GitHub release entry");
    if (
      entry.draft ||
      entry.prerelease ||
      entry.tag_name === candidate ||
      parseReleaseTag(entry.tag_name)?.kind !== "stable"
    )
      continue;
    if (typeof entry.published_at !== "string" || !entry.published_at)
      throw new Error(`publication date missing for ${entry.tag_name}`);
    if (published.has(entry.tag_name))
      throw new Error(`ambiguous published release ${entry.tag_name}`);
    published.add(entry.tag_name);
  }
  const candidates = [...published]
    .filter((tag) =>
      target.kind === "stable"
        ? (compareStableVersions(tag, candidate) ?? 0) < 0
        : true,
    )
    .toSorted((a, b) => compareStableVersions(b, a) ?? 0);
  for (const tag of candidates) {
    if (target.kind === "stable") return tag;
    const commit = stableCommits[tag];
    if (!commit)
      throw new Error(`the commit of the published ${tag} cannot be resolved`);
    if (commit !== target.commit) return tag;
  }
  if (published.size === 0 && allowFirst) return null;
  throw new Error("no published version precedes the candidate");
}

if (import.meta.main) {
  const [candidate, commit, listing, flag, ...extra] = process.argv.slice(2);
  if (
    !parseReleaseTag(candidate) ||
    !/^[0-9a-f]{40}$/.test(commit ?? "") ||
    !listing ||
    (flag !== undefined && flag !== "--allow-first") ||
    extra.length
  )
    throw new Error(
      "usage: bun scripts/release-predecessor.ts <candidate-tag> <candidate-commit> <release-listing> [--allow-first]",
    );
  const refs =
    await Bun.$`git for-each-ref --format=${"%(refname:strip=2) %(*objectname) %(objectname)"} refs/tags`.text();
  const stableCommits: Record<string, string> = {};
  for (const line of refs.trim().split("\n")) {
    const [tag, peeled, object] = line.split(" ");
    if (parseReleaseTag(tag)?.kind === "stable")
      stableCommits[tag] = peeled || object;
  }
  const tag = releasePredecessor(
    candidate,
    await Bun.file(listing).json(),
    flag === "--allow-first",
    stableCommits,
  );
  if (!tag) console.log("- -");
  else {
    const previous = stableCommits[tag] ?? "";
    if (!/^[0-9a-f]{40}$/.test(previous))
      throw new Error(`cannot resolve the commit of ${tag}`);
    console.log(`${tag} ${previous}`);
  }
}
