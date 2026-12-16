const signature =
  /\n?-----BEGIN (?:PGP|SSH) SIGNATURE-----[\s\S]*-----END (?:PGP|SSH) SIGNATURE-----\s*$/;

/**
 * The release notes an annotated version tag carries: its message without a
 * signature. Refuses a lightweight tag, a tag of something other than a
 * commit, or an empty message, since every published version has notes.
 */
export function tagNotes(
  tag: string,
  refs: unknown,
  annotated: (sha: string) => unknown,
): string {
  if (!Array.isArray(refs)) throw new Error(`cannot read the tag ${tag}`);
  const matches = refs.filter((entry) => entry?.ref === `refs/tags/${tag}`);
  if (matches.length !== 1) throw new Error(`the tag ${tag} does not exist`);
  const object = matches[0].object;
  if (object?.type !== "tag" || !/^[0-9a-f]{40}$/.test(object.sha ?? ""))
    throw new Error(
      `${tag} is a lightweight tag; create an annotated tag whose message is the changelog`,
    );
  const body = annotated(object.sha) as {
    tag?: unknown;
    message?: unknown;
    object?: { type?: unknown };
  } | null;
  if (body?.tag !== tag || body.object?.type !== "commit")
    throw new Error(`${tag} does not tag a commit`);
  const notes =
    typeof body.message === "string"
      ? body.message.replace(signature, "").trim()
      : "";
  if (!notes)
    throw new Error(`${tag} has an empty message; it holds the notes`);
  if (notes.length > 100_000)
    throw new Error(`the notes of ${tag} exceed 100,000 characters`);
  return notes;
}

async function githubJson(path: string): Promise<unknown> {
  return JSON.parse(
    await Bun.$`gh api -H ${"Cache-Control: no-cache"} ${path}`.text(),
  );
}

/** Reads the notes of an annotated version tag from GitHub. */
export async function readTagNotes(
  repository: string,
  tag: string,
): Promise<string> {
  const refs = await githubJson(
    `repos/${repository}/git/matching-refs/tags/${tag}`,
  );
  const matches = Array.isArray(refs)
    ? refs.filter((entry) => entry?.ref === `refs/tags/${tag}`)
    : [];
  const sha = matches.length === 1 ? matches[0].object?.sha : undefined;
  const annotated =
    matches[0]?.object?.type === "tag" && /^[0-9a-f]{40}$/.test(sha ?? "")
      ? await githubJson(`repos/${repository}/git/tags/${sha}`)
      : null;
  return tagNotes(tag, refs, () => annotated);
}

if (import.meta.main) {
  const [tag, output, ...extra] = process.argv.slice(2);
  const repository = process.env.GITHUB_REPOSITORY ?? "";
  try {
    if (
      !tag ||
      !output ||
      extra.length ||
      !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)
    )
      throw new Error(
        "usage: GITHUB_REPOSITORY=<owner/name> bun scripts/release-notes.ts <tag> <output>",
      );
    await Bun.write(output, `${await readTagNotes(repository, tag)}\n`);
  } catch (error) {
    console.error(
      `Release notes failed: ${Error.isError(error) ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}
