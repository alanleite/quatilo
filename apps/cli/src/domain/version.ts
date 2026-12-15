// Release channels and versions (docs/architecture/distribution.md#versions-and-channels).

export const channels = ["stable", "test"] as const;
export type Channel = (typeof channels)[number];

/** `vMAJOR.MINOR.PATCH`, the tag of a stable version; the same rule as `@quatilo/release-schema`. */
export const stableVersionPattern =
  /^v(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$/;
export const testTagPattern = /^release-[0-9a-f]{40}$/;

/** Whether a tag names a release: a stable version or a test build. */
export const isReleaseTag = (tag: string): boolean =>
  stableVersionPattern.test(tag) || testTagPattern.test(tag);

/** Negative when `a` is older, zero when equal, positive when newer; null when either is not a stable version. */
export function compareStableVersions(a: string, b: string): number | null {
  const left = stableVersionPattern.exec(a);
  const right = stableVersionPattern.exec(b);
  if (!left || !right) return null;
  for (const index of [1, 2, 3]) {
    const difference = Number(left[index]) - Number(right[index]);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** What an upgrade looks for: the newest release of a channel, or one exact tag. */
export type ReleaseSelection =
  | Readonly<{ kind: "channel"; channel: Channel }>
  | Readonly<{ kind: "tag"; tag: string }>;

/**
 * What `quatilo upgrade` looks for: the exact `--version`, otherwise the
 * `--channel` given, the installation's recorded channel, or stable.
 */
export function upgradeSelection(
  choice: Readonly<{ channel?: Channel; version?: string }>,
  recorded: Channel | undefined,
): ReleaseSelection {
  return choice.version
    ? { kind: "tag", tag: choice.version }
    : { kind: "channel", channel: choice.channel ?? recorded ?? "stable" };
}

/** Whether a published release belongs to what a selection asks for; a pre-release is never a stable version. */
export function inSelection(
  selection: ReleaseSelection,
  tag: string,
  prerelease: boolean,
): boolean {
  if (selection.kind === "tag")
    return (
      tag === selection.tag && !(prerelease && stableVersionPattern.test(tag))
    );
  return selection.channel === "stable"
    ? !prerelease && stableVersionPattern.test(tag)
    : testTagPattern.test(tag);
}

/** A published release as the GitHub listing describes it. */
export type ListedRelease = Readonly<{
  id: number;
  tag: string;
  created: string;
}>;

/**
 * Orders the releases a selection keeps, newest first: stable versions by
 * version, test builds by publication time, then GitHub's release id.
 */
export function newestFirst<T extends ListedRelease>(
  selection: ReleaseSelection,
  releases: readonly T[],
): readonly T[] {
  return releases.toSorted((a, b) =>
    selection.kind === "channel" && selection.channel === "stable"
      ? (compareStableVersions(b.tag, a.tag) ?? 0)
      : b.created.localeCompare(a.created) || b.id - a.id,
  );
}

/** A release as its index identifies it. */
export type ReleasePoint = Readonly<{
  version: string | null;
  commit: string;
  timestamp: string;
}>;

/**
 * Where a candidate stands against the installed release: by version when both
 * have one, otherwise by the commit's UTC time. The same commit is "same";
 * equal versions of different commits are never newer.
 */
export function releaseDirection(
  installed: ReleasePoint,
  candidate: ReleasePoint,
): "same" | "newer" | "older" {
  if (installed.commit === candidate.commit) return "same";
  if (installed.version !== null && candidate.version !== null) {
    const order = compareStableVersions(candidate.version, installed.version);
    return order !== null && order > 0 ? "newer" : "older";
  }
  return candidate.timestamp < installed.timestamp ? "older" : "newer";
}

/** The name an operator sees: the version, or `release-<commit>` for a test build. */
export function releaseLabel(
  release: Readonly<{ version: string | null; commit: string }>,
): string {
  return release.version ?? `release-${release.commit}`;
}

/** The running executable: a release build or the source checkout. */
export type BuildVersion =
  | (ReleasePoint & Readonly<{ kind: "release" }>)
  | Readonly<{ kind: "source" }>;

/** The line `quatilo --version` prints, and `quatilo status` shows. */
export function versionLine(build: BuildVersion): string {
  return build.kind === "source"
    ? "quatilo development build (source checkout)"
    : `quatilo ${releaseLabel(build)} (commit ${build.commit}, ${build.timestamp})`;
}
