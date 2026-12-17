// A local stand-in of the GitHub routes the adapter calls
// (specs/016-orchestrator/research.md R9), served on 127.0.0.1 from the fake
// code host's state, so the GitHub adapter is tested with no network.
import { githubRepository } from "../../src/domain/github.ts";
import type {
  CodeHostControl,
  FakePull,
} from "../../src/testing/code-host.fake.ts";
import { pullUrl } from "../../src/testing/code-host.fake.ts";

export type StandIn = Readonly<{
  url: string;
  /** Every request: method, path with query, and whether its token was right. */
  requests: () => readonly Readonly<{
    method: string;
    path: string;
    authorized: boolean;
  }>[];
  stop: () => void;
}>;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const sameRepository = (p: FakePull, owner: string, name: string) => {
  const r = githubRepository(p.repository);
  return r?.owner === owner && r.name === name;
};

function pullJson(p: FakePull) {
  return {
    number: p.number,
    title: p.title,
    html_url: pullUrl(p.repository, p.number),
    state: p.state === "open" ? "open" : "closed",
    merged: p.state === "merged",
    merged_at:
      p.state === "merged" ? (p.endedAt ?? "2026-01-01T00:00:00Z") : null,
    merged_by: p.state === "merged" && p.endedBy ? { login: p.endedBy } : null,
    closed_at:
      p.state === "open" ? null : (p.endedAt ?? "2026-01-01T00:00:00Z"),
    merge_commit_sha: p.state === "merged" ? p.mergeCommit : null,
    mergeable: p.state === "open" ? p.mergeable : null,
    mergeable_state:
      p.state !== "open"
        ? "unknown"
        : p.mergeable === false
          ? "dirty"
          : p.behind
            ? "behind"
            : p.blocked
              ? "blocked"
              : p.mergeable === null
                ? "unknown"
                : "clean",
    draft: false,
    head: { sha: p.head, ref: p.branch },
    base: { ref: p.base },
  };
}

export function startStandIn(control: CodeHostControl): StandIn {
  const requests: { method: string; path: string; authorized: boolean }[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const authorized =
        request.headers.get("authorization") === `Bearer ${control.token()}`;
      requests.push({
        method: request.method,
        path: `${url.pathname}${url.search}`,
        authorized,
      });
      if (!authorized) return json(401, { message: "Bad credentials" });
      if (control.isDown()) return json(503, { message: "unavailable" });
      if (url.pathname === "/graphql" && request.method === "POST") {
        const body = (await request.json()) as {
          variables: { owner: string; name: string; number: number };
        };
        const p = control
          .pulls()
          .find(
            (candidate) =>
              candidate.number === body.variables.number &&
              sameRepository(
                candidate,
                body.variables.owner,
                body.variables.name,
              ),
          );
        return json(200, {
          data: {
            repository: {
              pullRequest: p
                ? {
                    headRefOid: p.head,
                    reviewDecision:
                      p.review === "required"
                        ? "REVIEW_REQUIRED"
                        : p.review === "changes-requested"
                          ? "CHANGES_REQUESTED"
                          : p.review === "approved"
                            ? "APPROVED"
                            : null,
                  }
                : null,
            },
          },
        });
      }
      const parts = url.pathname.split("/").filter(Boolean);
      const [repos, owner, name, kind, a, b] = parts;
      if (repos !== "repos" || owner === undefined || name === undefined)
        return json(404, { message: "Not Found" });
      const pulls = control
        .pulls()
        .filter((p) => sameRepository(p, owner, name));
      const repositoryOf = (number: number) =>
        pulls.find((p) => p.number === number)?.repository;
      if (
        kind === "git" &&
        a === "refs" &&
        b === "heads" &&
        request.method === "DELETE"
      ) {
        const branch = parts.slice(6).map(decodeURIComponent).join("/");
        const repository =
          pulls.find((p) => p.branch === branch)?.repository ??
          pulls[0]?.repository;
        if (repository === undefined)
          return json(422, { message: "Reference does not exist" });
        return control.apply.deleteBranch(repository, branch) === "deleted"
          ? new Response(null, { status: 204 })
          : json(422, { message: "Reference does not exist" });
      }
      if (
        kind === "issues" &&
        a !== undefined &&
        b === "comments" &&
        request.method === "POST"
      ) {
        const repository = repositoryOf(Number(a));
        if (repository === undefined)
          return json(404, { message: "Not Found" });
        const body = (await request.json()) as { body?: unknown };
        if (typeof body.body !== "string")
          return json(422, { message: "body is required" });
        const answer = control.apply.comment(repository, Number(a), body.body);
        return answer === "commented"
          ? json(201, { id: 1, body: body.body })
          : json(404, { message: answer.refused });
      }
      if (
        kind === "issues" &&
        a !== undefined &&
        b === undefined &&
        request.method === "GET"
      ) {
        const pull = pulls.find((p) => p.number === Number(a));
        if (pull === undefined) return json(404, { message: "Not Found" });
        return json(200, {
          number: pull.number,
          state: pull.state === "open" ? "open" : "closed",
          closed_by:
            pull.state !== "open" && pull.endedBy
              ? { login: pull.endedBy }
              : null,
        });
      }
      if (kind === undefined && request.method === "GET") {
        const repository = pulls[0]?.repository;
        if (repository === undefined)
          return json(404, { message: "Not Found" });
        const allowed = control.allowedMergeMethods(repository);
        return json(200, {
          allow_merge_commit: allowed.includes("merge"),
          allow_squash_merge: allowed.includes("squash"),
          allow_rebase_merge: allowed.includes("rebase"),
        });
      }
      if (kind === "rules" && a === "branches" && request.method === "GET")
        return json(200, []);
      if (kind === "pulls" && a === undefined && request.method === "GET") {
        const head = url.searchParams.get("head") ?? "";
        const base = url.searchParams.get("base");
        const state = url.searchParams.get("state") ?? "open";
        return json(
          200,
          pulls
            .filter(
              (p) =>
                (state === "all" || p.state === state) &&
                `${owner}:${p.branch}` === head &&
                (base === null || p.base === base),
            )
            .slice(0, Number(url.searchParams.get("per_page") ?? "30"))
            .map(pullJson),
        );
      }
      if (kind === "pulls" && a !== undefined) {
        const pull = pulls.find((p) => p.number === Number(a));
        if (pull === undefined) return json(404, { message: "Not Found" });
        if (b === undefined && request.method === "GET")
          return json(200, pullJson(pull));
        if (b === undefined && request.method === "PATCH") {
          const body = (await request.json()) as { state?: unknown };
          if (body.state !== "closed")
            return json(422, { message: "unsupported change" });
          const answer = control.apply.close(pull.repository, pull.number);
          return answer === "closed"
            ? json(
                200,
                pullJson(
                  control.pull(pull.repository, pull.number) as FakePull,
                ),
              )
            : json(422, { message: answer.refused });
        }
        const body = (await request.json().catch(() => ({}))) as Record<
          string,
          string
        >;
        if (b === "update-branch" && request.method === "PUT") {
          const answer = control.apply.update(
            pull.repository,
            pull.number,
            body.expected_head_sha ?? "",
          );
          return answer === "updated"
            ? json(202, { message: "Updating pull request branch." })
            : json(422, { message: answer.refused });
        }
        if (b === "merge" && request.method === "PUT") {
          const method = body.merge_method;
          if (
            method !== undefined &&
            method !== "merge" &&
            method !== "squash" &&
            method !== "rebase"
          )
            return json(422, { message: "invalid merge method" });
          const answer = control.apply.merge(
            pull.repository,
            pull.number,
            body.sha ?? "",
            method,
            body.commit_title,
          );
          if ("merged" in answer)
            return json(200, { sha: answer.merged, merged: true });
          if ("lost" in answer) return json(502, { message: "Bad Gateway" });
          return json(answer.refused === "the head moved" ? 409 : 405, {
            message: answer.refused,
          });
        }
      }
      if (kind === "commits" && a !== undefined) {
        const perPage = Number(url.searchParams.get("per_page") ?? "30");
        const checks = pulls.find((p) => p.head === a)?.checks ?? [];
        const statuses = checks;
        if (b === "status")
          return json(200, {
            total_count: statuses.length,
            statuses: statuses.slice(0, perPage).map((c) => ({
              context: c.name,
              state:
                c.state === "passed"
                  ? "success"
                  : c.state === "failed"
                    ? "failure"
                    : "pending",
            })),
          });
      }
      return json(404, { message: "Not Found" });
    },
  });
  return {
    url: `http://127.0.0.1:${server.port}`,
    requests: () => [...requests],
    stop: () => server.stop(true),
  };
}
