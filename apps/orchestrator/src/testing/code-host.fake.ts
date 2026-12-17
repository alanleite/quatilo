// The in-memory code host: pull requests a test opens and changes through
// its control, with GitHub's rules for repositories and the token. The local
// stand-in of GitHub's API in the integration tests serves the same state,
// so the GitHub adapter passes the same contract suite.
import type { MergeMethod } from "@quatilo/contracts";
import { githubProblems } from "../domain/github.ts";
import type { Check, PullRequest } from "../domain/merge.ts";
import { tokenVariable } from "../domain/workspace.ts";
import type { CodeHost } from "../ports.ts";

export type FakePull = {
  repository: string;
  number: number;
  branch: string;
  base: string;
  head: string;
  state: "open" | "closed" | "merged";
  mergeCommit: string | null;
  mergeable: boolean | null;
  behind: boolean;
  blocked: boolean;
  review: PullRequest["review"];
  checks: Check[];
  /** The pull request's title, which a squash merge's commit title repeats. */
  title: string;
  /** The comments on it, in order. */
  comments: string[];
  /** Who merged or closed it on the host and when, absent or null when the host does not say. */
  endedBy?: string | null;
  endedAt?: string | null;
};

export type CodeHostControl = Readonly<{
  token: () => string | null;
  setToken: (token: string | null) => void;
  /**
   * Opens a pull request from the branch to the base, mergeable with no
   * check, and returns its number; the branch exists on the host from then.
   */
  open: (
    repository: string,
    input: Readonly<{
      branch: string;
      base: string;
      head: string;
      title?: string;
    }>,
  ) => number;
  /** Whether the branch exists in the repository. */
  hasBranch: (repository: string, branch: string) => boolean;
  /** Adds the branch to the repository, as a push does. */
  pushBranch: (repository: string, branch: string) => void;
  pull: (repository: string, number: number) => FakePull | undefined;
  pulls: () => readonly FakePull[];
  patch: (
    repository: string,
    number: number,
    change: Partial<FakePull>,
  ) => void;
  /** A person merges the open pull request on the host, as someone outside the Orchestrator does. */
  mergeOutside: (
    repository: string,
    number: number,
    ended: Readonly<{ by: string | null; at: string | null; commit?: string }>,
  ) => void;
  /** A person closes the open pull request on the host without merging it. */
  closeOutside: (
    repository: string,
    number: number,
    ended: Readonly<{ by: string | null; at: string | null }>,
  ) => void;
  /** The code host cannot be reached while down. */
  setDown: (down: boolean) => void;
  isDown: () => boolean;
  /** The next merge happens but its answer is lost. */
  loseNextMerge: () => void;
  /** The next merge is refused with this reason. */
  refuseNextMerge: (reason: string) => void;
  /** Every merge in the repository is refused with this reason, until null. */
  refuseMergesIn: (repository: string, reason: string | null) => void;
  allowMergeMethods: (
    repository: string,
    methods: readonly MergeMethod[],
  ) => void;
  allowedMergeMethods: (repository: string) => readonly MergeMethod[];
  /** Called on each merge; its answer is the merge commit. */
  onMerge: (hook: (pull: FakePull) => string) => void;
  /** Every merge, in order. */
  merges: () => readonly Readonly<{
    repository: string;
    number: number;
    commit: string;
    method?: MergeMethod;
    commitTitle?: string;
  }>[];
  /** Every call the port received, by name. */
  calls: () => readonly string[];
  /** What the GitHub routes do, shared by the fake and the stand-in. */
  apply: Readonly<{
    merge: (
      repository: string,
      number: number,
      head: string,
      method?: MergeMethod,
      commitTitle?: string,
    ) =>
      | Readonly<{ merged: string }>
      | Readonly<{ refused: string }>
      | Readonly<{ lost: string }>;
    update: (
      repository: string,
      number: number,
      head: string,
    ) => "updated" | Readonly<{ refused: string }>;
    /** Comments on the pull request; refused when there is none. */
    comment: (
      repository: string,
      number: number,
      body: string,
    ) => "commented" | Readonly<{ refused: string }>;
    /** Closes an open pull request; closed stays closed, merged is refused. */
    close: (
      repository: string,
      number: number,
    ) => "closed" | Readonly<{ refused: string }>;
    /** Deletes the branch; "missing" when it is not there. */
    deleteBranch: (repository: string, branch: string) => "deleted" | "missing";
  }>;
}>;

export type FakeCodeHost = Readonly<{
  host: CodeHost;
  control: CodeHostControl;
}>;

const toPullRequest = (p: FakePull, url: string): PullRequest => ({
  number: p.number,
  url,
  head: p.head,
  state: p.state,
  mergeCommit: p.state === "merged" ? p.mergeCommit : null,
  mergeable: p.state === "open" ? p.mergeable : null,
  behind: p.state === "open" && p.behind,
  blocked: p.state === "open" && p.blocked,
  review: p.review,
  checks: p.checks.map((c) => ({ ...c })),
});

export const pullUrl = (repository: string, number: number) =>
  `${repository.replace(/\.git$/, "")}/pull/${number}`;

export function createFakeCodeHost(
  token: string | null = "fake-token",
): FakeCodeHost {
  let current = token;
  let down = false;
  let lose = false;
  let refuse: string | null = null;
  const refusing = new Map<string, string>();
  const methodsByRepo = new Map<string, readonly MergeMethod[]>();
  const methods = (repository: string): readonly MergeMethod[] =>
    methodsByRepo.get(repository) ?? ["merge", "squash", "rebase"];
  let hook: (pull: FakePull) => string = (p) =>
    `merge-${p.repository
      .split("/")
      .at(-1)
      ?.replace(/\.git$/, "")}-${p.number}`;
  const pulls: FakePull[] = [];
  const branches = new Set<string>();
  const branchKey = (repository: string, branch: string) =>
    `${repository}\u0000${branch}`;
  const merges: ReturnType<CodeHostControl["merges"]>[number][] = [];
  const calls: string[] = [];
  const find = (repository: string, number: number) =>
    pulls.find((p) => p.repository === repository && p.number === number);

  const apply: CodeHostControl["apply"] = {
    merge(repository, number, head, method, commitTitle) {
      const p = find(repository, number);
      if (p === undefined) return { refused: "no such pull request" };
      const always = refusing.get(repository);
      if (always !== undefined) return { refused: always };
      if (refuse !== null) {
        const reason = refuse;
        refuse = null;
        return { refused: reason };
      }
      if (p.state !== "open")
        return { refused: "the pull request is not open" };
      if (p.head !== head) return { refused: "the head moved" };
      if (method !== undefined && !methods(repository).includes(method))
        return { refused: "merge method disabled" };
      if (p.mergeable !== true || p.blocked)
        return { refused: "the pull request is not mergeable" };
      const commit = hook(p);
      p.state = "merged";
      p.mergeCommit = commit;
      merges.push({
        repository,
        number,
        commit,
        ...(method === undefined ? {} : { method }),
        ...(commitTitle === undefined ? {} : { commitTitle }),
      });
      if (lose) {
        lose = false;
        return { lost: "the answer was lost" };
      }
      return { merged: commit };
    },
    update(repository, number, head) {
      const p = find(repository, number);
      if (p === undefined || p.state !== "open")
        return { refused: "the pull request is not open" };
      if (p.head !== head) return { refused: "the head moved" };
      if (!p.behind) return { refused: "the branch is not behind" };
      p.behind = false;
      p.head = `${p.head}-updated`;
      return "updated";
    },
    comment(repository, number, body) {
      const p = find(repository, number);
      if (p === undefined) return { refused: "no such pull request" };
      p.comments.push(body);
      return "commented";
    },
    close(repository, number) {
      const p = find(repository, number);
      if (p === undefined) return { refused: "no such pull request" };
      if (p.state === "merged")
        return { refused: "the pull request is merged" };
      p.state = "closed";
      return "closed";
    },
    deleteBranch(repository, branch) {
      return branches.delete(branchKey(repository, branch))
        ? "deleted"
        : "missing";
    },
  };

  const control: CodeHostControl = {
    token: () => current,
    setToken: (t) => {
      current = t;
    },
    open(repository, input) {
      const number =
        pulls.filter((p) => p.repository === repository).length + 1;
      pulls.push({
        repository,
        number,
        branch: input.branch,
        base: input.base,
        head: input.head,
        state: "open",
        mergeCommit: null,
        mergeable: true,
        behind: false,
        blocked: false,
        review: null,
        checks: [],
        title: input.title ?? `Quatilo ${input.branch}`,
        comments: [],
      });
      branches.add(branchKey(repository, input.branch));
      return number;
    },
    hasBranch: (repository, branch) =>
      branches.has(branchKey(repository, branch)),
    pushBranch: (repository, branch) => {
      branches.add(branchKey(repository, branch));
    },
    pull: (repository, number) => {
      const p = find(repository, number);
      return p === undefined ? undefined : structuredClone(p);
    },
    pulls: () => structuredClone(pulls),
    patch(repository, number, change) {
      const p = find(repository, number);
      if (p === undefined)
        throw new Error(`no pull request ${repository} #${number}`);
      Object.assign(p, change);
    },
    mergeOutside(repository, number, ended) {
      const p = find(repository, number);
      if (p?.state !== "open")
        throw new Error(`no open pull request ${repository} #${number}`);
      Object.assign(p, {
        state: "merged",
        mergeCommit: ended.commit ?? `outside-${p.number}`,
        endedBy: ended.by,
        endedAt: ended.at,
      });
    },
    closeOutside(repository, number, ended) {
      const p = find(repository, number);
      if (p?.state !== "open")
        throw new Error(`no open pull request ${repository} #${number}`);
      Object.assign(p, {
        state: "closed",
        endedBy: ended.by,
        endedAt: ended.at,
      });
    },
    setDown: (d) => {
      down = d;
    },
    isDown: () => down,
    loseNextMerge: () => {
      lose = true;
    },
    refuseNextMerge: (reason) => {
      refuse = reason;
    },
    refuseMergesIn: (repository, reason) => {
      if (reason === null) refusing.delete(repository);
      else refusing.set(repository, reason);
    },
    allowMergeMethods: (repository, allowed) => {
      methodsByRepo.set(repository, allowed);
    },
    allowedMergeMethods: methods,
    onMerge: (h) => {
      hook = h;
    },
    merges: () => [...merges],
    calls: () => [...calls],
    apply,
  };

  const unreachable = { unreachable: "the code host does not answer" };
  const host: CodeHost = {
    async problems(repositories) {
      calls.push("problems");
      return githubProblems(current, repositories, tokenVariable);
    },
    async findOpen(repository, branch, base) {
      calls.push("findOpen");
      if (down) return unreachable;
      const p = pulls.find(
        (x) =>
          x.repository === repository &&
          x.branch === branch &&
          x.base === base &&
          x.state === "open",
      );
      return p === undefined
        ? null
        : toPullRequest(p, pullUrl(repository, p.number));
    },
    async discover(repository, branch, base) {
      calls.push("discover");
      if (down) return unreachable;
      const listed = pulls.filter(
        (p) =>
          p.repository === repository && p.branch === branch && p.base === base,
      );
      if (listed.length >= 100)
        return { unreachable: "the pull request list may be incomplete" };
      const matching = listed.filter((p) => p.state !== "closed");
      if (matching.length > 1)
        return { unreachable: "more than one matching pull request" };
      const p = matching[0];
      if (p?.state === "merged" && !p.mergeCommit)
        return { unreachable: "the merged pull request has no merge commit" };
      return p === undefined
        ? null
        : toPullRequest(p, pullUrl(repository, p.number));
    },
    async read(repository, number) {
      calls.push("read");
      if (down) return unreachable;
      const p = find(repository, number);
      return p === undefined
        ? { unreachable: `no pull request #${number}` }
        : toPullRequest(p, pullUrl(repository, number));
    },
    async readState(repository, number) {
      calls.push("readState");
      if (down) return unreachable;
      const p = find(repository, number);
      if (p === undefined) return { unreachable: `no pull request #${number}` };
      if (p.state === "open") return { state: "open" };
      const ended = { by: p.endedBy ?? null, at: p.endedAt ?? null };
      return p.state === "merged"
        ? { state: "merged", commit: p.mergeCommit ?? p.head, ...ended }
        : { state: "closed", ...ended };
    },
    async updateBranch(repository, number, head) {
      calls.push("updateBranch");
      if (down) return unreachable;
      return apply.update(repository, number, head);
    },
    async merge(repository, number, head, policy) {
      calls.push("merge");
      if (policy !== undefined) {
        if (down)
          return {
            refused: "GitHub repository merge settings could not be read",
          };
        if (!methods(repository).includes(policy.method))
          return {
            refused: `GitHub repository settings disallow ${policy.method}`,
          };
        const pull = find(repository, number);
        if (pull?.base !== policy.base || pull.head !== head)
          return {
            refused:
              "The pull request's target branch or head changed before merge",
          };
      }
      if (down) return { unknown: "the code host does not answer" };
      const title = find(repository, number)?.title;
      const answer = apply.merge(
        repository,
        number,
        head,
        policy?.method,
        policy?.method === "squash" && title !== undefined
          ? `${title} (#${number})`
          : undefined,
      );
      if ("lost" in answer) return { unknown: answer.lost };
      if ("refused" in answer && answer.refused === "the head moved")
        return { unknown: answer.refused };
      return answer;
    },
    async closePullRequest(repository, number, comment) {
      calls.push("closePullRequest");
      if (down) return unreachable;
      const commented = apply.comment(repository, number, comment);
      const closed = apply.close(repository, number);
      if (closed !== "closed") return closed;
      return {
        closed: true,
        commentProblem: commented === "commented" ? null : commented.refused,
      };
    },
    async deleteBranch(repository, branch) {
      calls.push("deleteBranch");
      if (down) return unreachable;
      apply.deleteBranch(repository, branch);
      return "deleted";
    },
  };
  return { host, control };
}
