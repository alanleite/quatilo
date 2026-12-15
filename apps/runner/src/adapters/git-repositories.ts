// The Repositories port on the machine's `git` command
// (specs/015-runner-repositories, research R4 to R10). Each repository of a
// run has its working tree at `<run folder>/repos/<service>` and its Git
// data at `<run folder>/git/<service>`, used with both --git-dir and
// --work-tree, so no `.git` is ever written in a working tree. A bare clone
// per repository in the cache folder holds the objects, shared with each
// run's Git data as its alternate. The token is read from its file for each
// command that reaches an HTTPS remote and passed in that process's
// environment only.
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { lstat, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type TokenProvider,
  trustedApi,
  trustedRepository,
} from "@quatilo/github-auth";
import {
  type CommitResult,
  gitCredential,
  type PrepareResult,
  type PushResult,
} from "../domain/code.ts";
import type { Repositories } from "../ports.ts";
import {
  changesOf,
  createGitHubSigner,
  gitObjectId,
} from "./github-signed-commit.ts";

/** How long one Git command may run (research R10). */
export const gitCommandLimitMs = 10 * 60 * 1000;

type Ran = Readonly<{ code: number; stdout: string; stderr: string }>;

const reasonOf = (ran: Ran, what: string): string =>
  `${what} exited with ${ran.code}: ${(ran.stderr || ran.stdout).trim().slice(0, 1000)}`;

/** Git's environment: no machine configuration, hook, prompt or other transport. */
function gitEnvironment(
  author: Readonly<{ name: string; email: string }>,
): Record<string, string> {
  return {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: process.env.HOME ?? "/tmp",
    LC_ALL: "C",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
    GIT_ALLOW_PROTOCOL: "file:https:ssh",
    GIT_SSH_COMMAND: "ssh -o BatchMode=yes",
    GIT_AUTHOR_NAME: author.name,
    GIT_AUTHOR_EMAIL: author.email,
    GIT_COMMITTER_NAME: author.name,
    GIT_COMMITTER_EMAIL: author.email,
  };
}

const fixedOptions = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "commit.gpgsign=false",
  "-c",
  "core.autocrlf=false",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "gc.auto=0",
  "-c",
  "advice.detachedHead=false",
];

export function createGitRepositories(
  input: Readonly<{
    cacheFolder: string;
    apiUrl?: string;
    /** The token's file; read for each command that reaches an HTTPS remote. */
    tokenFile?: string;
    credential?: TokenProvider;
    author: Readonly<{ name: string; email: string }>;
    limitMs?: number;
  }>,
): Repositories {
  const environment = gitEnvironment(input.author);
  const limitMs = input.limitMs ?? gitCommandLimitMs;
  const appApi = input.apiUrl && trustedApi(input.apiUrl) ? input.apiUrl : null;
  const signer =
    appApi && input.credential
      ? createGitHubSigner(appApi, input.credential)
      : null;
  const signedRepository = (repository: string) =>
    signer !== null &&
    (trustedRepository(repository) ||
      (appApi !== null &&
        new URL(appApi).hostname !== "api.github.com" &&
        repository.startsWith("/")));
  const invalidateIfDenied = (ran: Ran) => {
    if (
      /\b(?:401|403)\b|authentication failed/i.test(
        `${ran.stdout}\n${ran.stderr}`,
      )
    )
      input.credential?.invalidate();
  };

  /** The token header for an HTTPS remote, read from its file for this one command. */
  const credentialFor = async (
    repository: string,
  ): Promise<Record<string, string> | { failed: string }> => {
    if (input.credential !== undefined && !repository.startsWith("/")) {
      if (!trustedRepository(repository))
        return { failed: "the repository must be an HTTPS GitHub repository" };
      const answer = await input.credential.get();
      if ("failed" in answer) return answer;
      return gitCredential(repository, answer.token, (text) =>
        Buffer.from(text).toString("base64"),
      );
    }
    if (!repository.startsWith("https://")) return {};
    let token: string;
    try {
      token = (
        readFileSync(input.tokenFile ?? "", "utf8").split("\n")[0] ?? ""
      ).trim();
    } catch {
      return { failed: "the code host token's file cannot be read" };
    }
    if (token === "") return { failed: "the code host token's file is empty" };
    return {
      ...gitCredential(repository, token, (text) =>
        Buffer.from(text).toString("base64"),
      ),
    };
  };

  const git = async (
    args: readonly string[],
    options: Readonly<{
      signal: AbortSignal;
      env?: Record<string, string>;
      stdin?: string;
      encode?: "base64";
    }>,
  ): Promise<Ran> => {
    if (options.signal.aborted)
      return { code: -1, stdout: "", stderr: "cancelled" };
    const child = Bun.spawn(
      [
        "git",
        ...fixedOptions,
        ...(input.credential ? ["-c", "http.followRedirects=false"] : []),
        ...args,
      ],
      {
        env: { ...environment, ...options.env },
        stdin: options.stdin === undefined ? "ignore" : "pipe",
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    if (options.stdin !== undefined) {
      child.stdin?.write(options.stdin);
      child.stdin?.end();
    }
    const kill = () => child.kill("SIGKILL");
    options.signal.addEventListener("abort", kill, { once: true });
    const timer = setTimeout(kill, limitMs);
    try {
      const [stdout, stderr, code] = await Promise.all([
        options.encode === "base64"
          ? new Response(child.stdout)
              .arrayBuffer()
              .then((bytes) => Buffer.from(bytes).toString("base64"))
          : new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      return { code, stdout, stderr };
    } finally {
      clearTimeout(timer);
      options.signal.removeEventListener("abort", kill);
    }
  };

  const cacheOf = (repository: string) =>
    join(
      input.cacheFolder,
      `${createHash("sha256").update(repository).digest("hex").slice(0, 32)}.git`,
    );

  const paths = (folder: string, service: string) => ({
    gitDir: join(folder, "git", service),
    workTree: join(folder, "repos", service),
  });

  const inRun = (folder: string, service: string): readonly string[] => {
    const p = paths(folder, service);
    return [`--git-dir=${p.gitDir}`, `--work-tree=${p.workTree}`];
  };

  /**
   * The cache's bare clone, created when missing: initialised under a name
   * of its own, then renamed into place, so a run never sees a half-made
   * clone and concurrent creations agree on the first one renamed.
   */
  const ensureCache = async (
    cache: string,
    signal: AbortSignal,
  ): Promise<string | null> => {
    if (existsSync(join(cache, "HEAD"))) return null;
    const fresh = `${cache}.${randomUUID()}.new`;
    try {
      await mkdir(input.cacheFolder, { recursive: true });
      const ran = await git(["init", "--bare", "-q", fresh], { signal });
      if (ran.code !== 0) return reasonOf(ran, "git init of the cache");
      await rename(fresh, cache).catch(async (error) => {
        if (!existsSync(join(cache, "HEAD"))) throw error;
      });
      return null;
    } catch (error) {
      return `the cache cannot be created: ${String(error)}`;
    } finally {
      await rm(fresh, { recursive: true, force: true });
    }
  };

  const prepare: Repositories["prepare"] = async ({
    folder,
    target,
    branch,
    prepare: mode,
    signal,
  }): Promise<PrepareResult> => {
    const failed = (reason: string): PrepareResult => ({
      kind: "failed",
      reason,
    });
    if (
      target.signedCommits &&
      branch !== target.base &&
      !signedRepository(target.repository)
    )
      return failed(
        "signed commits require GitHub App access to a GitHub repository",
      );
    const credential = await credentialFor(target.repository);
    if ("failed" in credential) return failed(credential.failed as string);
    const env = credential as Record<string, string>;
    const listed = await git(
      [
        "ls-remote",
        "--",
        target.repository,
        `refs/heads/${target.base}`,
        `refs/heads/${branch}`,
      ],
      { signal, env },
    );
    if (listed.code !== 0) {
      invalidateIfDenied(listed);
      return failed(
        input.credential
          ? `git ls-remote failed for ${target.repository}; check installation access and connectivity`
          : reasonOf(listed, "git ls-remote"),
      );
    }
    const heads = new Map(
      listed.stdout
        .split("\n")
        .filter((l) => l.includes("\t"))
        .map((l) => {
          const [commit, ref] = l.split("\t");
          return [ref ?? "", commit ?? ""] as const;
        }),
    );
    if (!heads.has(`refs/heads/${target.base}`))
      return failed(
        `the base branch ${target.base} does not exist on ${target.repository}`,
      );
    const branchExists = heads.has(`refs/heads/${branch}`);

    const cache = cacheOf(target.repository);
    const cacheProblem = await ensureCache(cache, signal);
    if (cacheProblem !== null) return failed(cacheProblem);
    const run = `refs/quatilo/${randomUUID()}`;
    const fetchCredential = await credentialFor(target.repository);
    if ("failed" in fetchCredential) return failed(fetchCredential.failed);
    const fetched = await git(
      [
        `--git-dir=${cache}`,
        "fetch",
        "-q",
        "--no-tags",
        "--no-write-fetch-head",
        "--",
        target.repository,
        `+refs/heads/${target.base}:${run}/base`,
        ...(branchExists ? [`+refs/heads/${branch}:${run}/branch`] : []),
      ],
      { signal, env: fetchCredential as Record<string, string> },
    );
    if (fetched.code !== 0) {
      invalidateIfDenied(fetched);
      return failed(
        input.credential
          ? `git fetch failed for ${target.repository}; check installation access and connectivity`
          : reasonOf(fetched, "git fetch"),
      );
    }
    const resolved = await git(
      [
        `--git-dir=${cache}`,
        "rev-parse",
        `${run}/base`,
        ...(branchExists ? [`${run}/branch`] : []),
      ],
      { signal },
    );
    if (resolved.code !== 0) return failed(reasonOf(resolved, "git rev-parse"));
    const [baseHead = "", fetchedBranch = ""] = resolved.stdout
      .trim()
      .split("\n");
    const branchHead = branchExists ? fetchedBranch : null;
    // Best effort: stable refs let the next fetch send only what is new;
    // a concurrent run holding their lock changes nothing.
    await git(
      [
        `--git-dir=${cache}`,
        "update-ref",
        `refs/heads/${target.base}`,
        baseHead,
      ],
      { signal },
    );
    if (branchHead !== null)
      await git(
        [
          `--git-dir=${cache}`,
          "update-ref",
          `refs/heads/${branch}`,
          branchHead,
        ],
        { signal },
      );
    for (const ref of [
      `${run}/base`,
      ...(branchExists ? [`${run}/branch`] : []),
    ])
      await git([`--git-dir=${cache}`, "update-ref", "-d", ref], { signal });

    const { gitDir, workTree } = paths(folder, target.service);
    try {
      await mkdir(workTree, { recursive: true });
    } catch (error) {
      return failed(`the working tree cannot be created: ${String(error)}`);
    }
    const init = await git(["init", "--bare", "-q", gitDir], { signal });
    if (init.code !== 0) return failed(reasonOf(init, "git init"));
    try {
      await writeFile(
        join(gitDir, "objects", "info", "alternates"),
        `${join(cache, "objects")}\n`,
      );
      // The commit after the session reads the base's head from here.
      await writeFile(join(gitDir, "quatilo-base"), `${baseHead}\n`);
    } catch (error) {
      return failed(`the run's Git data cannot be written: ${String(error)}`);
    }
    const configured = await git(
      [`--git-dir=${gitDir}`, "config", "core.bare", "false"],
      { signal },
    );
    if (configured.code !== 0)
      return failed(reasonOf(configured, "git config"));
    const start =
      mode === "from-scratch" || branchHead === null ? baseHead : branchHead;
    const checkout = await git(
      [
        ...inRun(folder, target.service),
        "checkout",
        "-q",
        "-f",
        "--detach",
        start,
      ],
      { signal },
    );
    if (checkout.code !== 0) return failed(reasonOf(checkout, "git checkout"));

    let conflicts: readonly string[] = [];
    if (mode === "update" && branchHead !== null) {
      const contained = await git(
        [
          `--git-dir=${gitDir}`,
          "merge-base",
          "--is-ancestor",
          baseHead,
          branchHead,
        ],
        { signal },
      );
      if (contained.code !== 0 && contained.code !== 1)
        return failed(reasonOf(contained, "git merge-base"));
      if (contained.code === 1) {
        const merged = await git(
          [
            ...inRun(folder, target.service),
            "merge",
            "--no-commit",
            "--no-ff",
            "-q",
            baseHead,
          ],
          { signal },
        );
        const unmerged = await git(
          [
            ...inRun(folder, target.service),
            "diff",
            "--name-only",
            "--diff-filter=U",
            "-z",
          ],
          { signal },
        );
        if (unmerged.code !== 0) return failed(reasonOf(unmerged, "git diff"));
        conflicts = unmerged.stdout
          .split("\0")
          .filter((p) => p !== "")
          .toSorted();
        const ok =
          merged.code === 0 || (merged.code === 1 && conflicts.length > 0);
        if (!ok) return failed(reasonOf(merged, "git merge"));
      }
    }
    return {
      kind: "prepared",
      ...target,
      branchHead,
      baseHead,
      conflicts,
    };
  };

  /** Every entry named `.git` in any letter case, without following links; paths relative to the root. */
  const gitEntries = async (root: string): Promise<readonly string[]> => {
    const found: string[] = [];
    const walk = async (relative: string): Promise<void> => {
      const entries = await readdir(join(root, relative), {
        withFileTypes: true,
      });
      for (const entry of entries) {
        const path = relative === "" ? entry.name : `${relative}/${entry.name}`;
        if (entry.name.toLowerCase() === ".git") found.push(path);
        else if (entry.isDirectory()) await walk(path);
      }
    };
    await walk("");
    return found;
  };

  async function signedHead(
    gitDir: string,
    local: string,
    message: string,
    {
      repository,
      expected,
    }: NonNullable<Parameters<Repositories["commit"]>[0]["sign"]>,
    changed: boolean,
    signal: AbortSignal,
  ): Promise<{ sha: string } | { failed: string }> {
    if (!signer || !signedRepository(repository))
      return {
        failed:
          "signed commits require GitHub App access to a GitHub repository",
      };
    const at = `--git-dir=${gitDir}`;
    if (expected !== null && expected !== local) {
      const ancestor = await git(
        [at, "merge-base", "--is-ancestor", expected, local],
        { signal },
      );
      if (ancestor.code !== 0)
        return {
          failed:
            "signed publication requires a fast-forward from the prepared branch head",
        };
    }
    if (!changed) {
      if (expected !== null && expected !== local)
        return {
          failed:
            "the prepared head differs and there is no new commit to sign",
        };
      return { sha: local };
    }

    const metadata = await git([at, "show", "-s", "--format=%T%n%P", local], {
      signal,
    });
    const [tree = "", parentLine = ""] = metadata.stdout.trimEnd().split("\n");
    const parents = parentLine.split(" ");
    const first = parents[0];
    if (
      metadata.code !== 0 ||
      !gitObjectId.test(tree) ||
      !first ||
      !parents.every((parent) => gitObjectId.test(parent))
    )
      return { failed: "cannot read the staged Git tree and parents" };
    const base = await git([at, "rev-parse", `${first}^{tree}`], { signal });
    const baseTree = base.stdout.trim();
    const delta = await git(
      [
        at,
        "diff-tree",
        "-r",
        "--raw",
        "--no-abbrev",
        "--no-renames",
        "-z",
        first,
        local,
      ],
      { signal, encode: "base64" },
    );
    const changes = delta.code === 0 ? changesOf(delta.stdout) : null;
    if (base.code !== 0 || !gitObjectId.test(baseTree) || changes === null)
      return {
        failed: "cannot describe the exact staged Git changes to GitHub",
      };

    const result = await signer({
      repository,
      message,
      tree,
      baseTree,
      parents,
      changes,
      signal,
      blob: async (sha) => {
        const contents = await git([at, "cat-file", "blob", sha], {
          signal,
          encode: "base64",
        });
        return contents.code === 0 ? contents.stdout : null;
      },
    });
    if ("failed" in result) return result;
    const auth = await credentialFor(repository);
    if ("failed" in auth) return { failed: auth.failed };
    const fetched = await git(
      [
        at,
        "fetch",
        "-q",
        "--no-tags",
        "--no-write-fetch-head",
        "--",
        repository,
        result.sha,
      ],
      { signal, env: auth },
    );
    if (fetched.code !== 0) {
      invalidateIfDenied(fetched);
      return { failed: "could not fetch the verified detached commit" };
    }
    const signed = await git(
      [at, "show", "-s", "--format=%T%n%P", result.sha],
      { signal },
    );
    if (
      signed.code !== 0 ||
      signed.stdout.trimEnd() !== metadata.stdout.trimEnd()
    )
      return {
        failed: "the fetched signed commit has a different tree or parents",
      };
    return result;
  }

  const commit: Repositories["commit"] = async ({
    folder,
    service,
    message,
    sign,
    signal,
  }): Promise<CommitResult> => {
    const { gitDir, workTree } = paths(folder, service);
    const failed = (reason: string): CommitResult => ({
      kind: "failed",
      reason,
    });
    // The root must still be the directory the Runner prepared, never a link (research R4).
    try {
      const root = await lstat(workTree);
      if (root.isSymbolicLink() || !root.isDirectory())
        return {
          kind: "invalid",
          problems: [`the working tree of ${service} is no longer a directory`],
        };
    } catch {
      return {
        kind: "invalid",
        problems: [`the working tree of ${service} is gone`],
      };
    }
    let metadata: readonly string[];
    try {
      metadata = await gitEntries(workTree);
    } catch (error) {
      return failed(`the working tree cannot be read: ${String(error)}`);
    }
    if (metadata.length > 0) {
      const checked = await git(
        [
          ...inRun(folder, service),
          "check-ignore",
          "--no-index",
          "--stdin",
          "-z",
        ],
        { signal, stdin: `${metadata.join("\0")}\0` },
      );
      if (checked.code !== 0 && checked.code !== 1)
        return failed(reasonOf(checked, "git check-ignore"));
      const ignoredPaths = new Set(checked.stdout.split("\0"));
      const outside = metadata.filter((p) => !ignoredPaths.has(p));
      if (outside.length > 0)
        return {
          kind: "invalid",
          problems: outside.map((p) => `Git metadata at ${service}/${p}`),
        };
    }
    const added = await git([...inRun(folder, service), "add", "-A"], {
      signal,
    });
    if (added.code !== 0) return failed(reasonOf(added, "git add"));
    const merging = existsSync(join(gitDir, "MERGE_HEAD"));
    const diff = await git(
      [...inRun(folder, service), "diff", "--cached", "--quiet", "HEAD"],
      { signal },
    );
    if (diff.code !== 0 && diff.code !== 1)
      return failed(reasonOf(diff, "git diff"));
    const changed = diff.code === 1;
    if (changed || merging) {
      const done = await git(
        [
          ...inRun(folder, service),
          "commit",
          "-q",
          "--no-verify",
          ...(merging ? ["--allow-empty"] : []),
          "-F",
          "-",
        ],
        { signal, stdin: message },
      );
      if (done.code !== 0) return failed(reasonOf(done, "git commit"));
    }
    const head = await git([`--git-dir=${gitDir}`, "rev-parse", "HEAD"], {
      signal,
    });
    if (head.code !== 0) return failed(reasonOf(head, "git rev-parse"));
    let baseHead: string;
    try {
      baseHead = readFileSync(join(gitDir, "quatilo-base"), "utf8").trim();
    } catch {
      return failed("the base's head recorded at preparation is missing");
    }
    const local = head.stdout.trim();
    const decided =
      sign === undefined
        ? { sha: local }
        : await signedHead(
            gitDir,
            local,
            message,
            sign,
            changed || merging,
            signal,
          );
    if ("failed" in decided) return failed(decided.failed);
    const sha = decided.sha;
    const counted = await git(
      [`--git-dir=${gitDir}`, "rev-list", "--count", `${baseHead}..${sha}`],
      { signal },
    );
    if (counted.code !== 0) return failed(reasonOf(counted, "git rev-list"));
    return {
      kind: changed || merging ? "committed" : "unchanged",
      head: sha,
      ahead: Number(counted.stdout.trim()) > 0,
    };
  };

  const push: Repositories["push"] = async ({
    folder,
    service,
    repository,
    branch,
    commit: sha,
    expected,
    signed,
    signal,
  }): Promise<PushResult> => {
    const credential = await credentialFor(repository);
    if ("failed" in credential)
      return { kind: "failed", reason: credential.failed as string };
    const { gitDir } = paths(folder, service);
    // The remote takes it only while its branch is still at `expected`, or
    // still absent for an empty value (research R6).
    const pushed = await git(
      [
        `--git-dir=${gitDir}`,
        "push",
        "--porcelain",
        `--force-with-lease=refs/heads/${branch}:${expected ?? ""}`,
        "--",
        repository,
        `${sha}:refs/heads/${branch}`,
      ],
      { signal, env: credential as Record<string, string> },
    );
    if (pushed.code === 0) return { kind: "pushed" };
    // The lease refused it, or the remote's own ref update met a newer head.
    if (
      /stale info|but expected|cannot lock ref/.test(
        `${pushed.stdout}\n${pushed.stderr}`,
      )
    )
      return { kind: "moved" };
    invalidateIfDenied(pushed);
    if (signed) {
      const current = await credentialFor(repository);
      if (!("failed" in current)) {
        const ref = `refs/heads/${branch}`;
        const observed = await git(["ls-remote", "--", repository, ref], {
          signal,
          env: current,
        });
        if (
          observed.code === 0 &&
          observed.stdout.trimEnd() === `${sha}\t${ref}`
        )
          return { kind: "pushed" };
      }
      return {
        kind: "failed",
        reason: "could not confirm the signed branch update",
      };
    }
    return {
      kind: "failed",
      reason: input.credential
        ? `git push failed for ${repository}; check installation access and connectivity`
        : reasonOf(pushed, "git push"),
    };
  };

  return { prepare, commit, push };
}
