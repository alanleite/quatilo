// The CodeHost on GitHub's REST API (specs/016-orchestrator/contracts/
// code-host.md, research.md R7, R8). It reads the token and the API's address
// each time it is used, from the workspace's `.env` and `orchestrator.yaml`,
// and never puts the token in an answer or a message.
import { mergeMethod } from "@quatilo/contracts";
import { z } from "zod";
import { githubProblems, githubRepository } from "../domain/github.ts";
import type {
  Check,
  MergeAnswer,
  PullRequest,
  Unreachable,
  UpdateAnswer,
} from "../domain/merge.ts";
import type { PullState } from "../domain/follow.ts";
import type { CloseAnswer, DeleteAnswer } from "../domain/pull-request.ts";
import type { MergePolicy } from "../domain/run.ts";
import { tokenVariable } from "../domain/workspace.ts";
import type { CodeHost } from "../ports.ts";

export type GitHubSettings = Readonly<{
  apiUrl: string;
  token: string | null;
  /** Why the settings cannot be used, such as an invalid `orchestrator.yaml`; nothing is sent then. */
  problem?: string | null;
}>;

type Answer =
  | Readonly<{
      kind: "answered";
      status: number;
      body: unknown;
      link: string | null;
    }>
  | Readonly<{ kind: "failed"; reason: string }>;

const timeoutMs = 15_000;
const page = 100;

const methodSetting = {
  merge: "allow_merge_commit",
  squash: "allow_squash_merge",
  rebase: "allow_rebase_merge",
} as const;
const branchRules = z.array(
  z.looseObject({
    type: z.string().min(1),
    parameters: z.unknown().optional(),
  }),
);
const pullRuleParameters = z.looseObject({
  allowed_merge_methods: z.array(mergeMethod).min(1).optional(),
});

const messageOf = (body: unknown): string => {
  const message = (body as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : "";
};

const describe = (a: Answer): string =>
  a.kind === "failed" ? a.reason : `GitHub answered ${a.status}`;

/** A GitHub user's login, or null when GitHub names none. */
const loginOf = (user: unknown): string | null => {
  const login = (user as { login?: unknown } | null)?.login;
  return typeof login === "string" && login !== "" ? login : null;
};

/** A GitHub time in UTC, or null when it is missing or malformed. */
const timeOf = (value: unknown): string | null =>
  typeof value === "string" &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value) &&
  Number.isFinite(Date.parse(value))
    ? value
    : null;

function checksOf(statuses: unknown): readonly Check[] {
  const s = statuses as {
    total_count?: number;
    statuses?: { context: string; state: string }[];
  };
  const fromStatuses = (s.statuses ?? []).map(
    (c): Check => ({
      name: c.context,
      state:
        c.state === "success"
          ? "passed"
          : c.state === "pending"
            ? "pending"
            : "failed",
    }),
  );
  const partial = (s.total_count ?? 0) > fromStatuses.length;
  return [
    ...fromStatuses,
    ...(partial
      ? [{ name: "more checks than were read", state: "pending" as const }]
      : []),
  ];
}

export function createGitHubCodeHost(
  settings: (() => Promise<GitHubSettings>) & { invalidate?: () => void },
): CodeHost {
  async function call(
    method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<Answer> {
    const { apiUrl, token, problem } = await settings();
    if (problem) return { kind: "failed", reason: problem };
    if (token === null || token === "")
      return {
        kind: "failed",
        reason: `the workspace's .env has no ${tokenVariable}`,
      };
    try {
      const baseUrl = apiUrl.replace(/\/$/, "");
      const endpoint =
        method === "POST" && path === "/graphql"
          ? `${baseUrl.replace(/\/api\/v3$/, "/api")}${path}`
          : `${baseUrl}${path}`;
      const response = await fetch(endpoint, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "user-agent": "quatilo-orchestrator",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status === 401) settings.invalidate?.();
      const text = await response.text();
      let parsed: unknown = null;
      try {
        parsed = text === "" ? null : JSON.parse(text);
      } catch {
        parsed = null;
      }
      return {
        kind: "answered",
        status: response.status,
        body: parsed,
        link: response.headers.get("link"),
      };
    } catch (error) {
      const name = (error as { name?: unknown } | null)?.name;
      return {
        kind: "failed",
        reason:
          name === "TimeoutError"
            ? "GitHub did not answer in time"
            : "GitHub could not be reached",
      };
    }
  }

  const repo = (repository: string) => {
    const r = githubRepository(repository);
    return r === null ? null : `/repos/${r.owner}/${r.name}`;
  };
  const offHost = (repository: string): Unreachable => ({
    unreachable: `the repository ${repository} names no owner and repository`,
  });

  /**
   * Why the policy forbids the merge, or the pull request's title, read in
   * the same check, which a squash merge's commit title repeats.
   */
  async function policyCheck(
    path: string,
    number: number,
    head: string,
    { base, method }: MergePolicy,
  ): Promise<string | Readonly<{ title: string | null }>> {
    const repository = await call("GET", path);
    if (repository.kind !== "answered" || repository.status !== 200)
      return `GitHub repository merge settings could not be read: ${describe(repository)}`;
    const enabled = z
      .record(z.string(), z.unknown())
      .safeParse(repository.body);
    const allowed = enabled.success
      ? enabled.data[methodSetting[method]]
      : undefined;
    if (typeof allowed !== "boolean")
      return `GitHub did not report whether ${method} is enabled`;
    if (!allowed) return `GitHub repository settings disallow ${method}`;

    const branch = await call(
      "GET",
      `${path}/rules/branches/${encodeURIComponent(base)}?per_page=${page}`,
    );
    if (branch.kind !== "answered" || branch.status !== 200)
      return `GitHub rules for the target branch could not be read: ${describe(branch)}`;
    const rules = branchRules.safeParse(branch.body);
    if (
      !rules.success ||
      rules.data.length >= page ||
      (branch.link !== null && /\brel\s*=\s*"?next"?/i.test(branch.link))
    )
      return "GitHub returned invalid or incomplete target branch rules";
    for (const rule of rules.data) {
      if (rule.type === "merge_queue")
        return "GitHub requires a merge queue for the target branch";
      if (rule.type === "required_linear_history" && method === "merge")
        return "GitHub requires linear history on the target branch";
      if (rule.type === "pull_request") {
        const params = pullRuleParameters.safeParse(rule.parameters);
        if (!params.success)
          return "GitHub returned invalid pull request rules for the target branch";
        if (params.data.allowed_merge_methods?.includes(method) === false)
          return `GitHub rules for the target branch disallow ${method}`;
      }
    }
    const pull = await call("GET", `${path}/pulls/${number}`);
    if (pull.kind !== "answered" || pull.status !== 200)
      return `The target pull request could not be confirmed: ${describe(pull)}`;
    const target = pull.body as {
      number?: unknown;
      title?: unknown;
      base?: { ref?: unknown };
      head?: { sha?: unknown };
    } | null;
    if (
      target?.number !== number ||
      target.base?.ref !== base ||
      target.head?.sha !== head
    )
      return "The pull request's target branch or head changed before merge";
    return {
      title:
        typeof target.title === "string" && target.title.trim() !== ""
          ? target.title.trim()
          : null,
    };
  }

  async function read(
    repository: string,
    number: number,
  ): Promise<PullRequest | Unreachable> {
    const base = repo(repository);
    if (base === null) return offHost(repository);
    const pull = await call("GET", `${base}/pulls/${number}`);
    if (pull.kind !== "answered" || pull.status !== 200)
      return { unreachable: describe(pull) };
    const p = pull.body as {
      number: number;
      html_url: string;
      state: string;
      merged?: boolean;
      merge_commit_sha?: string | null;
      mergeable?: boolean | null;
      mergeable_state?: string | null;
      draft?: boolean;
      head: { sha: string };
    };
    if (
      typeof p !== "object" ||
      p === null ||
      p.number !== number ||
      typeof p.head?.sha !== "string" ||
      p.head.sha === ""
    )
      return { unreachable: "GitHub answered 200 with an unexpected body" };
    const head = p.head.sha;
    const identity = githubRepository(repository);
    if (identity === null) return offHost(repository);
    const reviewAnswer = await call("POST", "/graphql", {
      query:
        "query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){headRefOid reviewDecision}}}",
      variables: { owner: identity.owner, name: identity.name, number },
    });
    if (reviewAnswer.kind !== "answered" || reviewAnswer.status !== 200)
      return { unreachable: describe(reviewAnswer) };
    const graphql = reviewAnswer.body as {
      errors?: unknown;
      data?: {
        repository?: {
          pullRequest?: { headRefOid?: unknown; reviewDecision?: unknown };
        };
      };
    } | null;
    const result = graphql?.data?.repository?.pullRequest;
    if (
      graphql?.errors !== undefined ||
      result?.headRefOid !== head ||
      !Object.hasOwn(result, "reviewDecision") ||
      ![null, "APPROVED", "REVIEW_REQUIRED", "CHANGES_REQUESTED"].includes(
        result.reviewDecision as string | null,
      )
    )
      return {
        unreachable:
          "GitHub returned an unknown or inconsistent review decision",
      };
    const statuses = await call(
      "GET",
      `${base}/commits/${head}/status?per_page=${page}`,
    );
    if (statuses.kind !== "answered" || statuses.status !== 200)
      return { unreachable: describe(statuses) };
    if (typeof statuses.body !== "object" || statuses.body === null)
      return { unreachable: "GitHub answered 200 with an unexpected body" };
    const statusBody = statuses.body as {
      total_count?: unknown;
      statuses?: unknown;
    };
    if (
      !Number.isInteger(statusBody.total_count) ||
      (statusBody.total_count as number) < 0 ||
      !Array.isArray(statusBody.statuses) ||
      (statusBody.total_count as number) < statusBody.statuses.length ||
      !statusBody.statuses.every(
        (status: unknown) =>
          typeof status === "object" &&
          status !== null &&
          typeof (status as { context?: unknown }).context === "string" &&
          ["success", "failure", "error", "pending"].includes(
            (status as { state?: string }).state ?? "",
          ),
      )
    )
      return { unreachable: "GitHub answered 200 with an unexpected body" };
    const merged = p.merged === true;
    return {
      number: p.number,
      url: p.html_url,
      head,
      state: merged ? "merged" : p.state === "open" ? "open" : "closed",
      mergeCommit: merged ? (p.merge_commit_sha ?? null) : null,
      mergeable: p.mergeable_state === "dirty" ? false : (p.mergeable ?? null),
      behind: p.mergeable_state === "behind",
      blocked:
        (p.mergeable_state !== "clean" && p.mergeable_state !== "behind") ||
        p.draft === true,
      review:
        result.reviewDecision === "REVIEW_REQUIRED"
          ? "required"
          : result.reviewDecision === "CHANGES_REQUESTED"
            ? "changes-requested"
            : result.reviewDecision === "APPROVED"
              ? "approved"
              : null,
      checks: checksOf(statuses.body),
    };
  }

  return {
    async problems(repositories) {
      const { token, apiUrl, problem } = await settings();
      if (problem) return [problem];
      const hostname = new URL(apiUrl).hostname;
      const allowLocal = ["127.0.0.1", "localhost", "[::1]"].includes(hostname);
      return githubProblems(token, repositories, tokenVariable, allowLocal);
    },

    async findOpen(repository, branch, base) {
      const path = repo(repository);
      const owner = githubRepository(repository)?.owner;
      if (path === null || owner === undefined) return offHost(repository);
      const query = new URLSearchParams({
        state: "open",
        head: `${owner}:${branch}`,
        base,
        per_page: String(page),
      });
      const list = await call("GET", `${path}/pulls?${query}`);
      if (list.kind !== "answered" || list.status !== 200)
        return { unreachable: describe(list) };
      if (!Array.isArray(list.body))
        return { unreachable: "GitHub answered 200 with an unexpected body" };
      const first = (list.body as { number: number }[])[0];
      return first === undefined ? null : read(repository, first.number);
    },

    async discover(repository, branch, base) {
      const path = repo(repository);
      const owner = githubRepository(repository)?.owner;
      if (path === null || owner === undefined) return offHost(repository);
      const query = new URLSearchParams({
        state: "all",
        head: `${owner}:${branch}`,
        base,
        per_page: String(page),
      });
      const list = await call("GET", `${path}/pulls?${query}`);
      if (list.kind !== "answered" || list.status !== 200)
        return { unreachable: describe(list) };
      if (
        !Array.isArray(list.body) ||
        list.body.length >= page ||
        (list.link !== null && /\brel\s*=\s*"?next"?/i.test(list.link))
      )
        return {
          unreachable: "GitHub returned an incomplete pull request list",
        };
      const candidates: { number: number; state: "open" | "merged" }[] = [];
      for (const item of list.body) {
        if (
          typeof item !== "object" ||
          item === null ||
          !Number.isSafeInteger(item.number) ||
          item.number <= 0 ||
          (item.state !== "open" && item.state !== "closed") ||
          !(item.merged_at === null || typeof item.merged_at === "string") ||
          (item.state === "open" && item.merged_at !== null) ||
          (typeof item.merged_at === "string" &&
            (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(item.merged_at) ||
              !Number.isFinite(Date.parse(item.merged_at))))
        )
          return { unreachable: "GitHub answered 200 with an unexpected body" };
        if (item.state === "open" || item.merged_at !== null)
          candidates.push({
            number: item.number,
            state: item.state === "open" ? "open" : "merged",
          });
      }
      if (candidates.length > 1)
        return { unreachable: "more than one matching pull request" };
      const candidate = candidates[0];
      if (candidate === undefined) return null;
      const result = await read(repository, candidate.number);
      if (
        "unreachable" in result ||
        (result.number === candidate.number &&
          result.state === candidate.state &&
          (result.state !== "merged" ||
            (typeof result.mergeCommit === "string" &&
              result.mergeCommit.length > 0)))
      )
        return result;
      return { unreachable: "GitHub returned an inconsistent pull request" };
    },

    read,

    async readState(repository, number): Promise<PullState | Unreachable> {
      const path = repo(repository);
      if (path === null) return offHost(repository);
      const pull = await call("GET", `${path}/pulls/${number}`);
      if (pull.kind !== "answered" || pull.status !== 200)
        return { unreachable: describe(pull) };
      const p = pull.body as {
        number?: unknown;
        state?: unknown;
        merged?: unknown;
        merge_commit_sha?: unknown;
        merged_at?: unknown;
        closed_at?: unknown;
        merged_by?: { login?: unknown } | null;
        head?: { sha?: unknown };
      } | null;
      if (
        typeof p !== "object" ||
        p === null ||
        p.number !== number ||
        (p.state !== "open" && p.state !== "closed")
      )
        return { unreachable: "GitHub answered 200 with an unexpected body" };
      if (p.state === "open") return { state: "open" };
      if (p.merged === true) {
        const commit =
          typeof p.merge_commit_sha === "string" && p.merge_commit_sha !== ""
            ? p.merge_commit_sha
            : typeof p.head?.sha === "string" && p.head.sha !== ""
              ? p.head.sha
              : null;
        if (commit === null)
          return { unreachable: "GitHub answered a merge without its commit" };
        return {
          state: "merged",
          commit,
          by: loginOf(p.merged_by),
          at: timeOf(p.merged_at),
        };
      }
      const issue = await call("GET", `${path}/issues/${number}`);
      const closedBy =
        issue.kind === "answered" && issue.status === 200
          ? loginOf((issue.body as { closed_by?: unknown } | null)?.closed_by)
          : null;
      return { state: "closed", by: closedBy, at: timeOf(p.closed_at) };
    },

    async updateBranch(repository, number, head): Promise<UpdateAnswer> {
      const path = repo(repository);
      if (path === null) return offHost(repository);
      const answer = await call(
        "PUT",
        `${path}/pulls/${number}/update-branch`,
        {
          expected_head_sha: head,
        },
      );
      if (answer.kind !== "answered") return { unreachable: describe(answer) };
      if (answer.status === 202) return "updated";
      return answer.status === 422 || answer.status === 409
        ? { refused: describe(answer) }
        : { unreachable: describe(answer) };
    },

    async merge(repository, number, head, policy): Promise<MergeAnswer> {
      const path = repo(repository);
      if (path === null)
        return {
          refused: `the repository ${repository} names no owner and repository`,
        };
      const { token, problem } = await settings();
      if (problem) return { refused: problem };
      if (token === null || token === "")
        return { refused: `the workspace's .env has no ${tokenVariable}` };
      const checked =
        policy === undefined
          ? { title: null }
          : await policyCheck(path, number, head, policy);
      if (typeof checked === "string") return { refused: checked };
      const answer = await call("PUT", `${path}/pulls/${number}/merge`, {
        sha: head,
        ...(policy === undefined ? {} : { merge_method: policy.method }),
        ...(policy?.method === "squash" && checked.title !== null
          ? { commit_title: `${checked.title} (#${number})` }
          : {}),
      });
      if (answer.kind !== "answered") return { unknown: describe(answer) };
      if (answer.status === 200) {
        const sha = (answer.body as { sha?: unknown } | null)?.sha;
        return typeof sha === "string"
          ? { merged: sha }
          : { unknown: "GitHub answered 200 without the merge commit" };
      }
      const rateLimited =
        answer.status === 409 ||
        answer.status === 429 ||
        (answer.status === 403 && /rate limit/i.test(messageOf(answer.body)));
      return answer.status >= 500 || rateLimited
        ? { unknown: describe(answer) }
        : { refused: describe(answer) };
    },

    async closePullRequest(repository, number, comment): Promise<CloseAnswer> {
      const path = repo(repository);
      if (path === null) return offHost(repository);
      const commented = await call(
        "POST",
        `${path}/issues/${number}/comments`,
        { body: comment },
      );
      const commentProblem =
        commented.kind === "answered" && commented.status === 201
          ? null
          : `the comment was not written: ${describe(commented)}`;
      const answer = await call("PATCH", `${path}/pulls/${number}`, {
        state: "closed",
      });
      if (answer.kind !== "answered") return { unreachable: describe(answer) };
      if (answer.status === 200) {
        const body = answer.body as {
          state?: unknown;
          merged?: unknown;
        } | null;
        if (body?.merged === true)
          return { refused: "the pull request is merged" };
        return body?.state === "closed"
          ? { closed: true, commentProblem }
          : { unreachable: "GitHub answered 200 with an unexpected body" };
      }
      return answer.status >= 500 || answer.status === 429
        ? { unreachable: describe(answer) }
        : { refused: describe(answer) };
    },

    async deleteBranch(repository, branch): Promise<DeleteAnswer> {
      const path = repo(repository);
      if (path === null) return offHost(repository);
      const ref = branch.split("/").map(encodeURIComponent).join("/");
      const answer = await call("DELETE", `${path}/git/refs/heads/${ref}`);
      if (answer.kind !== "answered") return { unreachable: describe(answer) };
      if (answer.status === 204) return "deleted";
      // GitHub answers 422 "Reference does not exist" for a branch already
      // gone, and 404 when it cannot find it.
      if (answer.status === 422 || answer.status === 404) return "deleted";
      return answer.status >= 500 || answer.status === 429
        ? { unreachable: describe(answer) }
        : { refused: describe(answer) };
    },
  };
}
