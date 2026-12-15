import {
  compareStableVersions,
  parseReleaseTag,
} from "@quatilo/release-schema";

/**
 * The published release a candidate's upgrade proof starts from: for a stable
 * version the highest published stable version below it, otherwise (and for a
 * test build) the nearest published release on the candidate's first-parent
 * history: a `release-<commit>` test build, pre-release or not, or a stable
 * version whose tag points there (`stableCommits`, tag to commit). Null only when
 * `allowFirst` and no other release is published.
 */
export function releasePredecessor(
  candidate: string,
  history: readonly string[],
  pages: unknown,
  allowFirst = false,
  stableCommits: Readonly<Record<string, string>> = {},
): string | null {
  const target = parseReleaseTag(candidate);
  if (!target) throw new Error(`invalid release tag ${candidate}`);
  if (!Array.isArray(pages) || pages.some((page) => !Array.isArray(page)))
    throw new Error("invalid GitHub release listing");
  const published = new Map<string, boolean>();
  for (const entry of pages.flat()) {
    if (
      typeof entry?.tag_name !== "string" ||
      typeof entry.draft !== "boolean" ||
      typeof entry.prerelease !== "boolean"
    )
      throw new Error("invalid GitHub release entry");
    const tag = parseReleaseTag(entry.tag_name);
    if (entry.draft || !tag || entry.tag_name === candidate) continue;
    if (tag.kind === "stable" && entry.prerelease) continue;
    if (typeof entry.published_at !== "string" || !entry.published_at)
      throw new Error(`publication date missing for ${entry.tag_name}`);
    if (published.has(entry.tag_name))
      throw new Error(`ambiguous published release ${entry.tag_name}`);
    published.set(entry.tag_name, entry.prerelease);
  }
  if (published.size === 0) {
    if (allowFirst) return null;
    throw new Error("no published release precedes the candidate");
  }
  if (target.kind === "stable") {
    const lower = [...published.keys()]
      .filter((tag) => (compareStableVersions(tag, candidate) ?? 0) < 0)
      .toSorted((a, b) => compareStableVersions(b, a) ?? 0);
    if (lower.length) return lower[0];
  }
  const stableAt = new Map<string, string>();
  for (const tag of published.keys())
    if (parseReleaseTag(tag)?.kind === "stable" && stableCommits[tag])
      stableAt.set(stableCommits[tag], tag);
  for (const commit of history.slice(1)) {
    if (published.has(`release-${commit}`)) return `release-${commit}`;
    const stable = stableAt.get(commit);
    if (stable) return stable;
  }
  throw new Error(
    "no published release on the candidate's first-parent history",
  );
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
  const history = await Bun.$`git rev-list --first-parent ${commit}`.text();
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
    history.trim().split("\n"),
    await Bun.file(listing).json(),
    flag === "--allow-first",
    stableCommits,
  );
  if (!tag) console.log("- -");
  else {
    const parsed = parseReleaseTag(tag);
    const previous =
      parsed?.kind === "test"
        ? parsed.commit
        : (
            await Bun.$`git rev-parse ${`refs/tags/${tag}^{commit}`}`.text()
          ).trim();
    if (!/^[0-9a-f]{40}$/.test(previous))
      throw new Error(`cannot resolve the commit of ${tag}`);
    console.log(`${tag} ${previous}`);
  }
}
