import type { TokenProvider } from "@quatilo/github-auth";
import { ownerAndName } from "../domain/code.ts";

export const gitObjectId = /^[0-9a-f]{40}$/;

type TreeEntry = Readonly<{
  path: string;
  mode: string;
  type: "blob" | "commit";
  sha: string | null;
}>;

export function changesOf(encoded: string): readonly TreeEntry[] | null {
  try {
    const raw = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(Buffer.from(encoded, "base64"));
    if (raw === "") return [];
    const entries = raw.split("\0");
    if (entries.pop() !== "" || entries.length % 2 !== 0) return null;
    const changes: TreeEntry[] = [];
    for (let i = 0; i < entries.length; i += 2) {
      const match =
        /^:(\d{6}) (\d{6}) [0-9a-f]{40} ([0-9a-f]{40}) ([ADMT])$/.exec(
          entries[i] ?? "",
        );
      const path = entries[i + 1];
      if (!match || !path) return null;
      const [, oldMode, newMode, sha, status] = match;
      const mode = status === "D" ? oldMode : newMode;
      if (
        mode !== "100644" &&
        mode !== "100755" &&
        mode !== "120000" &&
        mode !== "160000"
      )
        return null;
      changes.push({
        path,
        mode,
        type: mode === "160000" ? "commit" : "blob",
        sha: status === "D" ? null : (sha ?? null),
      });
    }
    return changes;
  } catch {
    return null;
  }
}

type Candidate = Readonly<{
  repository: string;
  message: string;
  baseTree: string;
  tree: string;
  parents: readonly string[];
  changes: readonly TreeEntry[];
  blob: (sha: string) => Promise<string | null>;
  signal: AbortSignal;
}>;

type Answer = Readonly<{ sha: string }> | Readonly<{ failed: string }>;

export function createGitHubSigner(apiUrl: string, credential: TokenProvider) {
  const api = apiUrl.replace(/\/$/, "");
  return async (candidate: Candidate): Promise<Answer> => {
    const named = ownerAndName(candidate.repository);
    if (named === null) return { failed: "cannot name the GitHub repository" };
    const base = `${api}/repos/${encodeURIComponent(named.owner)}/${encodeURIComponent(named.name)}/git`;
    let refusal: string | null = null;
    const post = async (kind: "blobs" | "trees" | "commits", body: unknown) => {
      try {
        if (candidate.signal.aborted) return null;
        const auth = await credential.get();
        if ("failed" in auth) {
          refusal = "GitHub App authentication failed";
          return null;
        }
        const answer = await fetch(`${base}/${kind}`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${auth.token}`,
            accept: "application/vnd.github+json",
            "content-type": "application/json",
            "x-github-api-version": "2022-11-28",
            "user-agent": "quatilo-runner",
          },
          body: JSON.stringify(body),
          redirect: "error",
          signal: AbortSignal.any([
            candidate.signal,
            AbortSignal.timeout(30_000),
          ]),
        });
        if (answer.status === 401) credential.invalidate();
        if (answer.status === 201) return await answer.json();
        refusal = `GitHub's Git Database API answered HTTP ${answer.status} to ${kind}`;
        return null;
      } catch {
        return null;
      }
    };
    const failed = (reason: string): Answer => ({ failed: refusal ?? reason });
    const uploaded = new Set<string>();
    for (const change of candidate.changes) {
      if (
        change.type !== "blob" ||
        change.sha === null ||
        uploaded.has(change.sha)
      )
        continue;
      const content = await candidate.blob(change.sha);
      if (content === null) return { failed: "cannot read a staged Git blob" };
      const result = (await post("blobs", { content, encoding: "base64" })) as {
        sha?: unknown;
      } | null;
      if (result?.sha !== change.sha)
        return failed("GitHub did not confirm a staged Git blob");
      uploaded.add(change.sha);
    }
    if (candidate.tree !== candidate.baseTree) {
      const result = (await post("trees", {
        base_tree: candidate.baseTree,
        tree: candidate.changes,
      })) as { sha?: unknown } | null;
      if (result?.sha !== candidate.tree)
        return failed("GitHub did not confirm the exact staged Git tree");
    }
    const commit = (await post("commits", {
      message: candidate.message,
      tree: candidate.tree,
      parents: candidate.parents,
    })) as {
      sha?: unknown;
      tree?: { sha?: unknown };
      parents?: { sha?: unknown }[];
      verification?: { verified?: unknown; reason?: unknown };
    } | null;
    if (
      typeof commit?.sha !== "string" ||
      !gitObjectId.test(commit.sha) ||
      commit.verification?.verified !== true ||
      commit.verification.reason !== "valid"
    )
      return failed("GitHub did not confirm a verified commit signature");
    if (
      commit.tree?.sha !== candidate.tree ||
      !Array.isArray(commit.parents) ||
      commit.parents.length !== candidate.parents.length ||
      !candidate.parents.every(
        (sha, index) => commit.parents?.[index]?.sha === sha,
      )
    )
      return { failed: "the signed commit has a different tree or parents" };
    return { sha: commit.sha };
  };
}
