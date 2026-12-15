export const stableVersionPattern =
  /^v(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$/;
export const testTagPattern = /^release-[0-9a-f]{40}$/;

export type ReleaseTag =
  | Readonly<{
      kind: "stable";
      tag: string;
      parts: readonly [number, number, number];
    }>
  | Readonly<{ kind: "test"; tag: string; commit: string }>;

export function parseReleaseTag(tag: unknown): ReleaseTag | null {
  if (typeof tag !== "string") return null;
  if (testTagPattern.test(tag))
    return { kind: "test", tag, commit: tag.slice("release-".length) };
  const match = stableVersionPattern.exec(tag);
  if (!match) return null;
  const parts = [Number(match[1]), Number(match[2]), Number(match[3])] as const;
  return parts.every(Number.isSafeInteger)
    ? { kind: "stable", tag, parts }
    : null;
}

/** Negative when `a` is older, zero when equal, positive when newer; null when either is not a stable version. */
export function compareStableVersions(a: string, b: string): number | null {
  const left = parseReleaseTag(a);
  const right = parseReleaseTag(b);
  if (left?.kind !== "stable" || right?.kind !== "stable") return null;
  for (let index = 0; index < 3; index++)
    if (left.parts[index] !== right.parts[index])
      return left.parts[index] - right.parts[index];
  return 0;
}

/** The GitHub release tag of an index: its version, or `release-<commit>` for a test build. */
export function releaseTag(
  release: Readonly<{ version?: string; commit: string }>,
): string {
  return release.version ?? `release-${release.commit}`;
}

/** The Git ref the release workflow ran on, which its provenance names. */
export function attestationRef(version: string | undefined | null): string {
  return version ? `refs/tags/${version}` : "refs/heads/main";
}
