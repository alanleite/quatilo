// The GitHub adapter passes the same contract as the fake, against the local
// stand-in of GitHub's API that serves the fake's state; no test reaches
// GitHub (FR-024).
import { afterAll, describe, expect, test } from "bun:test";
import { createGitHubCodeHost } from "../../src/adapters/github-code-host.ts";
import { codeHostContract } from "../../src/testing/code-host.contract.ts";
import { createFakeCodeHost } from "../../src/testing/code-host.fake.ts";
import { apiRepository } from "../../src/testing/fixtures.ts";
import { type StandIn, startStandIn } from "./github-stand-in.ts";

const token = "github_pat_stand_in_secret_value";
const standIns: StandIn[] = [];
afterAll(() => {
  for (const s of standIns) s.stop();
});

function setup() {
  const { control } = createFakeCodeHost(token);
  const standIn = startStandIn(control);
  standIns.push(standIn);
  const host = createGitHubCodeHost(async () => ({
    apiUrl: standIn.url,
    token: control.token(),
  }));
  return { host, control, standIn };
}

codeHostContract("GitHub, against the stand-in", async () => {
  const { host, control } = setup();
  return { host, control, token };
});

describe("GitHub adapter specifics (research R7, R8)", () => {
  test("an explicit method intersects branch rules and refuses incomplete policy without a write", async () => {
    let rules: unknown = [];
    let next: string | undefined;
    let status = 200;
    let repositoryStatus = 200;
    let repositorySettings: unknown = {
      allow_merge_commit: true,
      allow_squash_merge: true,
      allow_rebase_merge: true,
    };
    let pullStatus = 200;
    let mergeStatus = 200;
    const writes: unknown[] = [];
    const paths: string[] = [];
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const path = new URL(request.url).pathname;
        paths.push(path);
        if (request.method === "PUT") {
          writes.push(await request.json());
          return Response.json(
            { sha: "merge-result" },
            { status: mergeStatus },
          );
        }
        if (path.endsWith("/rules/branches/release%2Fstable"))
          return Response.json(rules, {
            status,
            headers: next ? { link: next } : {},
          });
        if (path.endsWith("/pulls/1"))
          return Response.json(
            {
              number: 1,
              base: { ref: "release/stable" },
              head: { sha: "head" },
            },
            { status: pullStatus },
          );
        return Response.json(repositorySettings, { status: repositoryStatus });
      },
    });
    try {
      const host = createGitHubCodeHost(async () => ({
        apiUrl: `http://127.0.0.1:${server.port}`,
        token,
      }));
      const squash = { base: "release/stable", method: "squash" } as const;
      rules = [
        {
          type: "pull_request",
          parameters: { allowed_merge_methods: ["merge", "squash"] },
        },
        {
          type: "pull_request",
          parameters: { allowed_merge_methods: ["merge"] },
        },
      ];
      expect(await host.merge(apiRepository, 1, "head", squash)).toMatchObject({
        refused: expect.stringContaining("disallow squash"),
      });
      expect(
        await host.merge(apiRepository, 1, "head", {
          ...squash,
          method: "rebase",
        }),
      ).toMatchObject({ refused: expect.stringContaining("disallow rebase") });
      rules = [{ type: "required_linear_history" }];
      expect(
        await host.merge(apiRepository, 1, "head", {
          ...squash,
          method: "merge",
        }),
      ).toMatchObject({ refused: expect.stringContaining("linear history") });
      rules = [{ type: "merge_queue" }];
      expect(await host.merge(apiRepository, 1, "head", squash)).toMatchObject({
        refused: expect.stringContaining("merge queue"),
      });
      rules = [
        { type: "pull_request", parameters: { allowed_merge_methods: [true] } },
      ];
      expect(await host.merge(apiRepository, 1, "head", squash)).toMatchObject({
        refused: expect.stringContaining("invalid"),
      });
      rules = [];
      next = '<https://api.github.com/more>; rel="next"';
      expect(await host.merge(apiRepository, 1, "head", squash)).toMatchObject({
        refused: expect.stringContaining("incomplete"),
      });
      next = undefined;
      status = 503;
      expect(await host.merge(apiRepository, 1, "head", squash)).toMatchObject({
        refused: expect.stringContaining("503"),
      });
      status = 200;
      repositoryStatus = 403;
      expect(await host.merge(apiRepository, 1, "head", squash)).toMatchObject({
        refused: expect.stringContaining("403"),
      });
      repositoryStatus = 200;
      for (const settings of [{}, { allow_squash_merge: "true" }]) {
        repositorySettings = settings;
        expect(
          await host.merge(apiRepository, 1, "head", squash),
        ).toMatchObject({
          refused: expect.stringContaining("did not report whether squash"),
        });
      }
      repositorySettings = { allow_squash_merge: true };
      pullStatus = 404;
      expect(await host.merge(apiRepository, 1, "head", squash)).toMatchObject({
        refused: expect.stringContaining("404"),
      });
      expect(writes).toEqual([]);

      pullStatus = 200;
      mergeStatus = 405;
      expect(await host.merge(apiRepository, 1, "head", squash)).toMatchObject({
        refused: expect.stringContaining("405"),
      });
      expect(writes).toEqual([{ sha: "head", merge_method: "squash" }]);
      paths.length = 0;
      mergeStatus = 200;
      expect(await host.merge(apiRepository, 1, "head")).toEqual({
        merged: "merge-result",
      });
      expect(paths).toEqual(["/repos/example/api/pulls/1/merge"]);
      expect(writes.at(-1)).toEqual({ sha: "head" });
    } finally {
      server.stop(true);
    }
  });

  test("discovery fails closed on malformed, incomplete or inconsistent GitHub results", async () => {
    let body: unknown = [];
    let link: string | undefined;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () =>
        Response.json(body, { headers: link ? { link } : undefined }),
    });
    try {
      const host = createGitHubCodeHost(async () => ({
        apiUrl: `http://127.0.0.1:${server.port}`,
        token,
      }));
      for (const invalid of [
        null,
        [{}],
        [{ number: 1, state: "future", merged_at: null }],
        [{ number: 1, state: "closed" }],
        [{ number: 1, state: "open", merged_at: "2026-01-01T00:00:00Z" }],
        Array.from({ length: 100 }, (_, i) => ({
          number: i + 1,
          state: "closed",
          merged_at: null,
        })),
      ]) {
        body = invalid;
        expect(await host.discover(apiRepository, "quatilo/x", "main")).toEqual(
          {
            unreachable: expect.any(String),
          },
        );
      }
      body = [];
      link = '<https://api.github.com/next>; rel="next"';
      expect(await host.discover(apiRepository, "quatilo/x", "main")).toEqual({
        unreachable: expect.any(String),
      });
      link = undefined;
      body = [
        { number: 1, state: "closed", merged_at: "2026-01-01T00:00:00Z" },
      ];
      expect(await host.discover(apiRepository, "quatilo/x", "main")).toEqual({
        unreachable: expect.any(String),
      });
    } finally {
      server.stop(true);
    }
  });

  test("a merge refused by repository review rules is not retried", async () => {
    let calls = 0;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        calls++;
        return Response.json({ message: "review required" }, { status: 405 });
      },
    });
    try {
      const host = createGitHubCodeHost(async () => ({
        apiUrl: `http://127.0.0.1:${server.port}`,
        token: "installation-token",
      }));
      expect(await host.merge(apiRepository, 1, "head")).toEqual({
        refused: "GitHub answered 405",
      });
      expect(calls).toBe(1);
    } finally {
      server.stop(true);
    }
  });

  test("a lost merge response is unknown and is not replayed", async () => {
    let calls = 0;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        calls++;
        return new Response(null, { status: 502 });
      },
    });
    try {
      const host = createGitHubCodeHost(async () => ({
        apiUrl: `http://127.0.0.1:${server.port}`,
        token: "test-token",
      }));
      expect(await host.merge(apiRepository, 1, "head")).toEqual({
        unknown: "GitHub answered 502",
      });
      expect(calls).toBe(1);
    } finally {
      server.stop(true);
    }
  });

  test("invalidates rejected App tokens without replaying or exposing GitHub's response", async () => {
    let requests = 0;
    let invalidated = 0;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch() {
        requests++;
        return Response.json(
          { message: "token-secret-from-server" },
          { status: 401 },
        );
      },
    });
    try {
      const settings = Object.assign(
        async () => ({
          apiUrl: `http://127.0.0.1:${server.port}`,
          token: "token-secret-from-server",
        }),
        {
          invalidate: () => {
            invalidated++;
          },
        },
      );
      const host = createGitHubCodeHost(settings);
      const result = await host.read(apiRepository, 1);
      expect("unreachable" in result).toBe(true);
      expect(JSON.stringify(result)).not.toContain("token-secret-from-server");
      expect(requests).toBe(1);
      expect(invalidated).toBe(1);
    } finally {
      server.stop(true);
    }
  });

  test("local repositories are accepted only by a loopback stand-in", async () => {
    const { host } = setup();
    expect(await host.problems(["/tmp/example/api.git"])).toEqual([]);
    const production = createGitHubCodeHost(async () => ({
      apiUrl: "https://api.github.com",
      token,
    }));
    expect(await production.problems(["/tmp/example/api.git"])).toHaveLength(1);
  });

  test("it sends the token only as a bearer header and never reads check runs", async () => {
    const { host, control, standIn } = setup();
    const n = control.open(apiRepository, {
      branch: "quatilo/a",
      base: "main",
      head: "h1",
    });
    await host.read(apiRepository, n);
    expect(standIn.requests().every((r) => r.authorized)).toBe(true);
    expect(standIn.requests().map((r) => r.path)).toContain(
      "/repos/example/api/commits/h1/status?per_page=100",
    );
    expect(standIn.requests().some((r) => r.path.includes("check-runs"))).toBe(
      false,
    );
    expect(JSON.stringify(standIn.requests())).not.toContain(token);
  });

  test("more checks than one page counts as a check that has not reported", async () => {
    const { host, control } = setup();
    const n = control.open(apiRepository, {
      branch: "quatilo/b",
      base: "main",
      head: "h2",
    });
    control.patch(apiRepository, n, {
      checks: Array.from({ length: 101 }, (_, i) => ({
        name: `status/c${i}`,
        state: "passed" as const,
      })),
    });
    const read = await host.read(apiRepository, n);
    expect(
      "checks" in read && read.checks.filter((c) => c.state === "pending"),
    ).toEqual([{ name: "more checks than were read", state: "pending" }]);
  });

  test("commit statuses are read without check runs", async () => {
    const { host, control } = setup();
    const n = control.open(apiRepository, {
      branch: "quatilo/c",
      base: "main",
      head: "h3",
    });
    control.patch(apiRepository, n, {
      checks: [{ name: "status/ci", state: "failed" }],
    });
    const read = await host.read(apiRepository, n);
    expect("checks" in read && read.checks).toEqual([
      { name: "status/ci", state: "failed" },
    ]);
  });

  test("pull request aggregate states gate readiness without the Checks API", async () => {
    let mergeState: string | null | undefined = "clean";
    let mergeable: boolean | null = true;
    let draft = false;
    let statusCode = 200;
    let statusBody: unknown = { total_count: 0, statuses: [] };
    let reviewBody: unknown = {
      data: {
        repository: { pullRequest: { headRefOid: "h", reviewDecision: null } },
      },
    };
    const requests: string[] = [];
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const path = new URL(request.url).pathname;
        requests.push(path);
        if (path === "/graphql") return Response.json(reviewBody);
        if (path.endsWith("/check-runs"))
          return new Response("", { status: 403 });
        if (path.endsWith("/status") && statusCode !== 200)
          return Response.json(
            { message: "status unavailable" },
            { status: statusCode },
          );
        return Response.json(
          path.includes("/pulls/")
            ? {
                number: 1,
                html_url: "https://example.test/pr/1",
                state: "open",
                mergeable,
                mergeable_state: mergeState,
                draft,
                head: { sha: "h" },
              }
            : statusBody,
        );
      },
    });
    try {
      const host = createGitHubCodeHost(async () => ({
        apiUrl: `http://127.0.0.1:${server.port}`,
        token,
      }));
      for (const [state, blocked, behind, conflict] of [
        ["unknown", true, false, false],
        ["clean", false, false, false],
        ["unstable", true, false, false],
        ["blocked", true, false, false],
        ["draft", true, false, false],
        ["behind", false, true, false],
        ["dirty", true, false, true],
        [null, true, false, false],
        [undefined, true, false, false],
        ["future", true, false, false],
      ] as const) {
        mergeState = state;
        const read = await host.read(apiRepository, 1);
        expect(read).toMatchObject({
          blocked,
          behind,
          mergeable: !conflict,
        });
      }
      mergeState = "clean";
      draft = true;
      expect(await host.read(apiRepository, 1)).toMatchObject({
        blocked: true,
      });
      draft = false;
      mergeable = null;
      expect(await host.read(apiRepository, 1)).toMatchObject({
        mergeable: null,
      });
      statusCode = 403;
      expect(await host.read(apiRepository, 1)).toEqual({
        unreachable: "GitHub answered 403",
      });
      statusCode = 200;
      for (const invalid of [
        {},
        { total_count: 1, statuses: null },
        { total_count: 0, statuses: [{ context: "ci", state: "success" }] },
        { total_count: 1, statuses: [{ context: "ci" }] },
        { total_count: 1, statuses: [{ context: "ci", state: "other" }] },
      ]) {
        statusBody = invalid;
        expect(await host.read(apiRepository, 1)).toEqual({
          unreachable: "GitHub answered 200 with an unexpected body",
        });
      }
      for (const invalid of [
        { errors: [{ message: "unavailable" }] },
        {
          data: {
            repository: {
              pullRequest: { headRefOid: "new", reviewDecision: "APPROVED" },
            },
          },
        },
        { data: { repository: { pullRequest: { headRefOid: "h" } } } },
        {
          data: {
            repository: {
              pullRequest: { headRefOid: "h", reviewDecision: "FUTURE" },
            },
          },
        },
      ]) {
        reviewBody = invalid;
        expect(await host.read(apiRepository, 1)).toEqual({
          unreachable:
            "GitHub returned an unknown or inconsistent review decision",
        });
      }
      expect(requests.some((path) => path.endsWith("/check-runs"))).toBe(false);
    } finally {
      server.stop(true);
    }
  });

  test("a wrong token is unreachable on reads and refused on merges; no answer holds it", async () => {
    const { control, standIn } = setup();
    const wrong = createGitHubCodeHost(async () => ({
      apiUrl: standIn.url,
      token: "wrong-token",
    }));
    const n = control.open(apiRepository, {
      branch: "quatilo/d",
      base: "main",
      head: "h4",
    });
    const read = await wrong.read(apiRepository, n);
    expect(read).toEqual({
      unreachable: "GitHub answered 401",
    });
    expect(await wrong.merge(apiRepository, n, "h4")).toEqual({
      refused: "GitHub answered 401",
    });
    expect(JSON.stringify(read)).not.toContain("wrong-token");
  });

  test("a merge answered with a rate limit is unknown, never refused", async () => {
    const limited = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () =>
        new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
          status: 429,
        }),
    });
    try {
      const host = createGitHubCodeHost(async () => ({
        apiUrl: `http://127.0.0.1:${limited.port}`,
        token,
      }));
      expect(await host.merge(apiRepository, 1, "x")).toEqual({
        unknown: "GitHub answered 429",
      });
    } finally {
      limited.stop(true);
    }
  });

  test("a 200 answer with an unexpected body is unreachable, never a defect", async () => {
    const html = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () => new Response("<html>sign in</html>", { status: 200 }),
    });
    try {
      const host = createGitHubCodeHost(async () => ({
        apiUrl: `http://127.0.0.1:${html.port}`,
        token,
      }));
      const unexpected = {
        unreachable: "GitHub answered 200 with an unexpected body",
      };
      expect(await host.read(apiRepository, 1)).toEqual(unexpected);
      expect(await host.findOpen(apiRepository, "quatilo/x", "main")).toEqual(
        unexpected,
      );
    } finally {
      html.stop(true);
    }
  });

  test("invalid settings send nothing: reads are unreachable and merges refused", async () => {
    const { standIn } = setup();
    const host = createGitHubCodeHost(async () => ({
      apiUrl: standIn.url,
      token,
      problem: "orchestrator.yaml is invalid",
    }));
    expect(await host.read(apiRepository, 1)).toEqual({
      unreachable: "orchestrator.yaml is invalid",
    });
    expect(await host.merge(apiRepository, 1, "x")).toEqual({
      refused: "orchestrator.yaml is invalid",
    });
    expect(standIn.requests()).toEqual([]);
  });

  test("a code host that cannot be reached is unreachable, and a merge unknown", async () => {
    const closed = createGitHubCodeHost(async () => ({
      apiUrl: "http://127.0.0.1:9",
      token,
    }));
    expect(await closed.read(apiRepository, 1)).toEqual({
      unreachable: "GitHub could not be reached",
    });
    expect(await closed.merge(apiRepository, 1, "x")).toEqual({
      unknown: "GitHub could not be reached",
    });
  });

  test("closing after a failed comment still closes; deleting a branch already gone succeeds (spec 110)", async () => {
    const calls: { method: string; path: string; body: unknown }[] = [];
    let commentStatus = 403;
    let deleteStatus = 404;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const path = new URL(request.url).pathname;
        const body =
          request.method === "DELETE"
            ? null
            : await request.json().catch(() => null);
        calls.push({ method: request.method, path, body });
        if (path.endsWith("/comments"))
          return Response.json({ message: "no" }, { status: commentStatus });
        if (request.method === "PATCH")
          return Response.json({ number: 7, state: "closed", merged: false });
        return deleteStatus === 204
          ? new Response(null, { status: 204 })
          : Response.json({ message: "gone" }, { status: deleteStatus });
      },
    });
    try {
      const host = createGitHubCodeHost(async () => ({
        apiUrl: `http://127.0.0.1:${server.port}`,
        token,
      }));
      expect(await host.closePullRequest(apiRepository, 7, "Closed.")).toEqual({
        closed: true,
        commentProblem: "the comment was not written: GitHub answered 403",
      });
      expect(calls.slice(0, 2)).toEqual([
        {
          method: "POST",
          path: "/repos/example/api/issues/7/comments",
          body: { body: "Closed." },
        },
        {
          method: "PATCH",
          path: "/repos/example/api/pulls/7",
          body: { state: "closed" },
        },
      ]);
      commentStatus = 201;
      expect(await host.closePullRequest(apiRepository, 7, "Closed.")).toEqual({
        closed: true,
        commentProblem: null,
      });
      expect(await host.deleteBranch(apiRepository, "quatilo/art-1")).toBe(
        "deleted",
      );
      expect(calls.at(-1)).toMatchObject({
        method: "DELETE",
        path: "/repos/example/api/git/refs/heads/quatilo/art-1",
      });
      deleteStatus = 422;
      expect(await host.deleteBranch(apiRepository, "quatilo/art-1")).toBe(
        "deleted",
      );
      deleteStatus = 204;
      expect(await host.deleteBranch(apiRepository, "quatilo/art-1")).toBe(
        "deleted",
      );
      deleteStatus = 403;
      expect(await host.deleteBranch(apiRepository, "quatilo/art-1")).toEqual({
        refused: "GitHub answered 403",
      });
      deleteStatus = 502;
      expect(await host.deleteBranch(apiRepository, "quatilo/art-1")).toEqual({
        unreachable: "GitHub answered 502",
      });
      expect(JSON.stringify(calls)).not.toContain(token);
    } finally {
      server.stop(true);
    }
  });
});
