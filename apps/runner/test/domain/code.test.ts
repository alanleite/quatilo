// The pure decisions of code sessions (specs/015-runner-repositories).
import { describe, expect, test } from "bun:test";
import {
  codeProblems,
  codeReport,
  commitAuthor,
  commitMessage,
  gitCredential,
  gitVersionProblem,
  isInside,
  mountProblems,
  needsPullRequest,
  ownerAndName,
  type Prepared,
  pullRequestText,
  repositoriesFile,
  type Service,
  shouldPush,
  startCommit,
  targetsOf,
} from "../../src/domain/code.ts";

const svc = (id: string, branch = "main"): Service => ({
  version: 1,
  id,
  repository: `https://github.com/acme/${id}.git`,
  branch,
  dependsOn: [],
});

const B = "b".repeat(40);
const H = "c".repeat(40);
const N = "d".repeat(40);

const prepared = (branchHead: string | null): Prepared => ({
  service: "web",
  repository: "https://github.com/acme/web.git",
  base: "main",
  branchHead,
  baseHead: B,
  conflicts: [],
});

describe("codeProblems (research R13)", () => {
  const code = { branch: "quatilo/art-1", prepare: "continue" as const };

  test("none for a configured Runner, services and a branch apart from every base", () => {
    expect(codeProblems(code, [svc("web"), svc("api")], true)).toEqual([]);
  });

  test("a Runner without code configuration, and no service", () => {
    expect(codeProblems(code, [], false)).toEqual([
      "code: this Runner has no code configuration, so it runs no code session",
      "code: the workspace's services/ declares no service",
    ]);
  });

  test("a branch equal to any service's base branch, each named (CI-001)", () => {
    expect(
      codeProblems(
        { branch: "develop", prepare: "continue" },
        [svc("web"), svc("api", "develop"), svc("x", "develop")],
        true,
      ),
    ).toEqual([
      "code.branch: develop is the base branch of the service api; the Runner never pushes to a base branch",
      "code.branch: develop is the base branch of the service x; the Runner never pushes to a base branch",
    ]);
  });
});

describe("whether to push and to ensure a pull request (research R7)", () => {
  test.each([
    ["branch absent, no change", null, B, false],
    ["branch absent, a new commit", null, N, true],
    ["branch at H, no change", H, H, false],
    ["branch at H, a new commit", H, N, true],
    ["from scratch on H, no change", H, B, true],
  ] as const)("%s", (_, branchHead, head, push) => {
    expect(shouldPush(prepared(branchHead), head)).toBe(push);
  });

  test("the start commit is the branch's head, or the base's where it did not exist", () => {
    expect(startCommit(prepared(H))).toBe(H);
    expect(startCommit(prepared(null))).toBe(B);
  });

  test.each([
    [null, true, true, true],
    [null, false, false, false],
    [H, false, true, true],
    [H, true, false, false],
    [H, false, false, false],
  ] as const)(
    "branch %p, pushed %p, ahead %p: pull request %p",
    (branchHead, pushed, ahead, needed) => {
      expect(needsPullRequest(prepared(branchHead), pushed, ahead)).toBe(
        needed,
      );
    },
  );
});

describe("what the Runner composes", () => {
  const run = { runId: "item-1", attempt: 2 };

  test("the commit message names the skill, the run and the Runner", () => {
    expect(
      commitMessage({ run, skill: "implement-plan", runner: "runner-a" }),
    ).toBe(
      "implement-plan: run item-1, attempt 2\n\nCommitted by the Quatilo Runner runner-a with what the session changed.\n",
    );
    expect(commitAuthor("runner-a")).toEqual({
      name: "Quatilo Runner",
      email: "runner-a@runner.quatilo.invalid",
    });
  });

  test("without the requester's text, the pull request's title names the branch, its body the run, and a found one is never updated", () => {
    const legacy = {
      title: "Quatilo: quatilo/art-1",
      body: "Opened by the Quatilo Runner for the artifact's branch `quatilo/art-1`, after the run item-1, attempt 2.",
      update: false,
    };
    expect(pullRequestText({ run, branch: "quatilo/art-1" })).toEqual(legacy);
    expect(
      pullRequestText({
        run,
        branch: "quatilo/art-1",
        session: { summary: "Ignored.", checks: ["ignored"] },
      }),
    ).toEqual(legacy);
  });

  test("the session's repositories file", () => {
    expect(
      JSON.parse(
        repositoriesFile({ branch: "quatilo/art-1", prepare: "update" }, [
          { ...prepared(H), conflicts: ["a.ts"] },
          { ...prepared(null), service: "api" },
        ]),
      ),
    ).toEqual({
      branch: "quatilo/art-1",
      prepare: "update",
      repositories: [
        {
          service: "web",
          path: "/run/repos/web",
          base: "main",
          branchExisted: true,
          conflicts: ["a.ts"],
        },
        {
          service: "api",
          path: "/run/repos/api",
          base: "main",
          branchExisted: false,
          conflicts: [],
        },
      ],
    });
  });

  test("the report, one entry per prepared repository in order", () => {
    expect(
      codeReport(
        "quatilo/art-1",
        [prepared(H), { ...prepared(null), service: "api" }],
        [
          { service: "api", head: B, pushed: false, pullRequest: null },
          {
            service: "web",
            head: N,
            pushed: true,
            pullRequest: { number: 3, url: "u" },
          },
        ],
      ),
    ).toEqual({
      branch: "quatilo/art-1",
      repositories: [
        {
          service: "web",
          startCommit: H,
          endCommit: N,
          pushed: true,
          pullRequest: { number: 3, url: "u" },
        },
        {
          service: "api",
          startCommit: B,
          endCommit: B,
          pushed: false,
          pullRequest: null,
        },
      ],
    });
  });

  test("the targets keep the services' order", () => {
    expect(targetsOf([svc("api"), svc("web")]).map((t) => t.service)).toEqual([
      "api",
      "web",
    ]);
  });
});

describe("the code host and the token", () => {
  test.each([
    ["https://github.com/acme/shop.git", "acme", "shop"],
    ["https://github.com/acme/shop", "acme", "shop"],
    ["git@github.com:acme/shop.git", "acme", "shop"],
    ["ssh://git@github.com/acme/shop.git", "acme", "shop"],
    ["/tmp/remotes/acme/shop.git", "acme", "shop"],
    ["https://ghe.example.com/team/sub/shop.git/", "sub", "shop"],
  ])("%s is %s/%s", (repository, owner, name) => {
    expect(ownerAndName(repository)).toEqual({ owner, name });
  });

  test("a repository with one segment has no owner", () => {
    expect(ownerAndName("shop.git")).toBeNull();
  });

  test("the token goes only to an HTTPS repository's host, as a header in the environment", () => {
    expect(
      gitCredential("https://github.com/acme/shop.git", "t0k", (t) => `<${t}>`),
    ).toEqual({
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
      GIT_CONFIG_VALUE_0: "AUTHORIZATION: basic <x-access-token:t0k>",
    });
    expect(
      gitCredential("git@github.com:acme/shop.git", "t0k", (t) => t),
    ).toEqual({});
    expect(gitCredential("/tmp/acme/shop.git", "t0k", (t) => t)).toEqual({});
  });

  test.each([
    ["git version 2.39.5 (Apple Git-154)", null],
    ["git version 2.32.0", null],
    ["git version 3.0.1", null],
    [
      "git version 2.31.9",
      "the machine's Git is 2.31; code sessions need 2.32 or later",
    ],
    ["", "the machine's Git did not report its version: no output"],
  ])("Git %p", (output, problem) => {
    expect(gitVersionProblem(output)).toBe(problem);
  });
});

describe("the token file and the cache stay out of every mounted folder (spec FR-021)", () => {
  test("inside means the folder itself or below it, never a sibling with the same prefix", () => {
    expect(isInside("/a/b", "/a/b")).toBe(true);
    expect(isInside("/a/b/c", "/a/b/")).toBe(true);
    expect(isInside("/a/bc", "/a/b")).toBe(false);
  });

  test("each one inside a mounted folder is named", () => {
    expect(
      mountProblems({
        tokenFile: "/runs/token",
        cacheFolder: "/ws/cache",
        mounted: { "runs folder": "/runs", workspace: "/ws" },
      }),
    ).toEqual([
      "configuration code.tokenFile: /runs/token lies inside the runs folder /runs, which a container mounts",
      "configuration code.cacheFolder: /ws/cache lies inside the workspace /ws, which a container mounts",
    ]);
    expect(
      mountProblems({
        tokenFile: "/home/me/token",
        cacheFolder: "/home/me/cache",
        runsFolder: "/ws/runs",
        mounted: { "runs folder": "/ws/runs", workspace: "/ws" },
      }),
    ).toEqual([
      "configuration runsFolder: /ws/runs lies inside the workspace /ws, which a container mounts whole, so code sessions would see the run folders' Git data",
    ]);
    // The runs folder equal to the workspace or the credentials folder is refused too.
    expect(
      mountProblems({
        tokenFile: "/home/me/token",
        cacheFolder: "/home/me/cache",
        runsFolder: "/ws",
        mounted: { "runs folder": "/ws", workspace: "/ws" },
      }),
    ).toEqual([
      "configuration runsFolder: /ws lies inside the workspace /ws, which a container mounts whole, so code sessions would see the run folders' Git data",
    ]);
    expect(
      mountProblems({
        tokenFile: "/home/me/token",
        cacheFolder: "/home/me/cache",
        runsFolder: "/secrets",
        mounted: {
          "runs folder": "/secrets",
          "credentials folder": "/secrets",
        },
      }),
    ).toHaveLength(1);
    expect(
      mountProblems({
        tokenFile: "/home/me/token",
        cacheFolder: "/home/me/cache",
        mounted: { "runs folder": "/runs", workspace: "/ws" },
      }),
    ).toEqual([]);
  });
});
