// How the code host names a repository a service declares
// (specs/016-orchestrator/research.md R8).

export type GitHubRepository = Readonly<{ owner: string; name: string }>;

/**
 * The owner and name of a repository as the Runner reads them: the last two
 * segments of its path, so an HTTPS or SSH address, or a local path in tests,
 * names the same pull requests for both components.
 */
export function githubRepository(url: string): GitHubRepository | null {
  if (!url.startsWith("/") && !/^git@github\.com:/i.test(url)) {
    try {
      const parsed = new URL(url);
      if (
        parsed.hostname.toLowerCase() !== "github.com" ||
        (parsed.protocol !== "https:" && parsed.protocol !== "ssh:")
      )
        return null;
    } catch {
      return null;
    }
  }
  const path = url
    .replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "")
    .replace(/^[^/:]+@[^:/]+:/, "")
    .replace(/\.git\/?$/, "")
    .replace(/\/+$/, "");
  const segments = path.split(/[/:]/).filter((s) => s !== "");
  if (!url.startsWith("/") && segments.length !== 2) return null;
  const owner = segments[segments.length - 2];
  const name = segments[segments.length - 1];
  const part = /^[A-Za-z0-9_.-]+$/;
  return owner === undefined ||
    name === undefined ||
    !part.test(owner) ||
    !part.test(name)
    ? null
    : { owner, name };
}

/** The problems a code host on GitHub has with a token and repositories. */
export function githubProblems(
  token: string | null,
  repositories: readonly string[],
  tokenVariable: string,
  allowLocal = false,
): readonly string[] {
  return [
    ...(token === null || token === ""
      ? [`the workspace's .env has no ${tokenVariable}`]
      : []),
    ...repositories
      .filter(
        (r) =>
          githubRepository(r) === null || (r.startsWith("/") && !allowLocal),
      )
      .map(
        (r) =>
          `the repository ${r} is not on GitHub or names no owner and repository`,
      ),
  ];
}
