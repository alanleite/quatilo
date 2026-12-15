// runStep for code sessions on the fakes (specs/015-runner-repositories): the
// repositories prepared before the container, published after a run that
// would succeed, and nothing pushed on any other path (CI-005); a request
// without code runs as before (CI-004).
import { describe, expect, test } from "bun:test";
import type { RunPorts } from "../../src/app/run-step.ts";
import type { Service } from "../../src/domain/code.ts";
import type { StepRequest } from "../../src/domain/request.ts";
import { createFakeCodeHost } from "../../src/testing/code-host.fake.ts";
import {
  createFakeRepositories,
  type FakeRepositories,
} from "../../src/testing/repositories.fake.ts";
import {
  type Harness,
  type HarnessOptions,
  harness,
  hashOf,
  makeRequest,
  writesOutput,
} from "./harness.ts";

const branch = "quatilo/art-7f3a";
const folder = (attempt = 1) => `/runs/run-7f3a-${attempt}`;
const outcomeJson = '{"outcome":"done","reason":"implemented"}\n';

const service = (id: string, repository: string): Service => ({
  version: 1,
  id,
  repository,
  branch: "main",
  dependsOn: [],
});

const codeRequest = (
  prepare: "continue" | "update" | "from-scratch" = "continue",
  attempt = 1,
): StepRequest =>
  makeRequest({ attempt, code: { branch, prepare } } as Partial<StepRequest>);

/** A code harness over `count` remotes, named web, api, search in that order. */
async function code(
  count = 1,
  options: HarnessOptions & {
    prepare?: "continue" | "update" | "from-scratch";
    attempt?: number;
    signedCommits?: boolean;
  } = {},
) {
  const repositories = options.repositories ?? createFakeRepositories();
  const names = ["web", "api", "search"].slice(0, count);
  const remotes: string[] = [];
  for (const _ of names)
    remotes.push(await repositories.remote({ "a.txt": "a\n" }));
  const h = harness({
    ...options,
    request: codeRequest(options.prepare, options.attempt),
    services: names.map((n, i) => ({
      ...service(n, remotes[i] as string),
      signedCommits: options.signedCommits,
    })),
    repositories,
  });
  return { h, remotes, names, repositories };
}

/** The session edits these working trees and writes the outcome file, at its first snapshot. */
const edits = (
  h: Harness,
  changes: Readonly<Record<string, Readonly<Record<string, string | null>>>>,
  attempt = 1,
) =>
  h.onSnapshot(async (call) => {
    if (call !== 1) return;
    h.plantFile("output/files/outcome.json", outcomeJson);
    for (const [svc, files] of Object.entries(changes))
      for (const [path, text] of Object.entries(files))
        await h.repositories.tree.write(folder(attempt), svc, path, text);
  });

/** A value the test needs present. */
const must = <T>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new Error("missing");
  return value;
};

const noPushes = (h: Harness) => expect(h.repositories.pushes()).toEqual([]);

describe("signed code publication", () => {
  test("an accepted signed push proceeds to a pull request after a lost push reply", async () => {
    const { h, remotes, repositories } = await code(1, { signedCommits: true });
    edits(h, { web: { "a.txt": "web" } });
    repositories.loseNextPushAnswer();
    await h.run();
    expect(h.result().outcome).toBe("succeeded");
    expect(repositories.pushes()).toHaveLength(1);
    expect(h.eventsOf("run.repository-pushed")).toMatchObject([
      {
        service: "web",
        commit: await repositories.head(must(remotes[0]), branch),
      },
    ]);
    expect(h.eventsOf("run.pull-request-ready")).toMatchObject([
      { service: "web", opened: true },
    ]);
  });

  test("the second candidate's signing failure leaves both branches untouched", async () => {
    const { h, remotes, repositories } = await code(2, { signedCommits: true });
    edits(h, { web: { "a.txt": "web" }, api: { "a.txt": "api" } });
    await h.run((p) => ({
      ...p,
      code: p.code && {
        ...p.code,
        repositories: {
          ...p.code.repositories,
          commit: async (input) => {
            if (input.service === "api")
              repositories.failNext("sign", "signature was not verified");
            return repositories.repositories.commit(input);
          },
        },
      },
    }));
    expect(h.result().diagnostic).toBe("repository-failed");
    expect(h.eventsOf("run.repository-failed")).toMatchObject([
      { service: "api", phase: "commit", reason: "signature was not verified" },
    ]);
    for (const remote of remotes)
      expect(await repositories.head(remote, branch)).toBeNull();
    noPushes(h);
    expect(h.eventsOf("run.pull-request-ready")).toEqual([]);
  });

  test.each(["during", "after"] as const)(
    "cancellation %s preparing the candidate prevents publication",
    async (when) => {
      const { h, repositories } = await code(1, { signedCommits: true });
      edits(h, { web: { "a.txt": "web" } });
      await h.run((p) => ({
        ...p,
        code: p.code && {
          ...p.code,
          repositories: {
            ...p.code.repositories,
            commit: async (input) => {
              expect(input.sign).toMatchObject({ expected: null });
              if (when === "during") {
                h.cancel();
                return { kind: "failed", reason: "signing was interrupted" };
              }
              const result = await repositories.repositories.commit(input);
              expect(result.kind).toBe("committed");
              h.cancel();
              return result;
            },
          },
        },
      }));
      expect(h.result().diagnostic).toBe("cancelled");
      expect(h.eventsOf("run.repository-failed")).toEqual([]);
      noPushes(h);
      expect(h.eventsOf("run.pull-request-ready")).toEqual([]);
    },
  );
});

describe("read-only repositories", () => {
  test("all services are prepared when no list is specified", async () => {
    const repositories = createFakeRepositories();
    const web = await repositories.remote({ "a.txt": "one" });
    const api = await repositories.remote({ "a.txt": "two" });
    const h = harness({
      request: makeRequest({ readCode: {} }),
      services: [service("web", web), service("api", api)],
      repositories,
    });
    writesOutput(h);
    await h.run();
    expect(h.result().outcome).toBe("succeeded");
    expect(repositories.prepared().map((p) => p.service)).toEqual([
      "web",
      "api",
    ]);
    expect(h.repositories.pushes()).toEqual([]);
  });

  test("unknown services and an empty workspace are refused", async () => {
    const repositories = createFakeRepositories();
    const web = await repositories.remote({ "a.txt": "one" });
    for (const [options, problem] of [
      [
        {
          request: makeRequest({ readCode: { services: ["missing"] } }),
          services: [service("web", web)],
        },
        "readCode: unknown service missing",
      ],
      [
        { request: makeRequest({ readCode: {} }), services: [] },
        "readCode: no services declared",
      ],
      [
        {
          request: makeRequest({ readCode: {} }),
          services: [service("web", web)],
          codeConfigured: false,
        },
        "readCode: no code configuration",
      ],
    ] as const) {
      const h = harness({ ...options, repositories });
      expect(await h.run()).toMatchObject({
        kind: "refused",
        problems: [problem],
      });
      expect(h.containers.started()).toEqual([]);
    }
  });

  test("a later preparation failure removes the run folder and starts no container", async () => {
    const repositories = createFakeRepositories();
    const web = await repositories.remote({ "a.txt": "one" });
    const h = harness({
      request: makeRequest({ readCode: {} }),
      services: [service("web", web), service("api", repositories.unreachable)],
      repositories,
    });
    await h.run();
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "repository-failed",
    });
    expect(h.containers.started()).toEqual([]);
    expect(h.folders.names()).toEqual([]);
  });

  test("prepares selected base files, mounts read-only, and never publishes", async () => {
    const repositories = createFakeRepositories();
    const web = await repositories.remote({ "a.txt": "base" });
    const api = await repositories.remote({ "a.txt": "other" });
    await repositories.commitOnRemote(web, "main", { "a.txt": "current" });
    const h = harness({
      request: makeRequest({ readCode: { services: ["web"] } }),
      services: [service("web", web), service("api", api)],
      repositories,
    });
    let contents = "";
    let listing: unknown;
    h.onSnapshot(async (call) => {
      if (call !== 1) return;
      contents = (await repositories.tree.read(folder(), "web", "a.txt")) ?? "";
      listing = JSON.parse(
        h.folders.fileText(h.name, "input/repositories.json") ?? "null",
      );
      h.plantFile("output/files/fields.json", "{}");
    });
    let commits = 0;
    await h.run((ports) => ({
      ...ports,
      code: ports.code && {
        ...ports.code,
        repositories: {
          ...ports.code.repositories,
          commit: async (input) => {
            commits += 1;
            if (ports.code === null) throw new Error("code ports missing");
            return ports.code.repositories.commit(input);
          },
        },
      },
    }));
    expect(h.result().outcome).toBe("succeeded");
    expect(contents).toBe("current");
    expect(listing).toEqual({
      repositories: [{ service: "web", path: "/run/repos/web", base: "main" }],
    });
    expect(repositories.prepared().map((p) => p.service)).toEqual(["web"]);
    expect(
      h.containers
        .started()[0]
        ?.mounts.find((m) => m.target === "/run/repos/web")?.readOnly,
    ).toBe(true);
    expect(
      h.containers.started()[0]?.mounts.some((m) => m.source.includes("/git")),
    ).toBe(false);
    expect(h.repositories.pushes()).toEqual([]);
    expect(commits).toBe(0);
    expect(h.codeHost.calls()).toEqual([]);
  });
});

describe("runStep: a code session (spec 015)", () => {
  test("one repository: prepared before the container, committed, pushed to the branch, pull request opened, reported", async () => {
    const { h, remotes } = await code(1);
    const base = must(await h.repositories.head(remotes[0] as string, "main"));
    edits(h, { web: { "a.txt": "changed\n", "b.txt": "new\n" } });
    const end = await h.run();
    expect(end).toMatchObject({ decision: { outcome: "succeeded" } });
    const result = h.result();
    const head = must(await h.repositories.head(remotes[0] as string, branch));
    expect(result.code).toEqual({
      branch,
      repositories: [
        {
          service: "web",
          startCommit: base,
          endCommit: head,
          pushed: true,
          pullRequest: { number: 1, url: `${remotes[0]}/pull/1` },
        },
      ],
    });
    expect(
      await h.repositories.filesAt(remotes[0] as string, head ?? ""),
    ).toEqual({ "a.txt": "changed\n", "b.txt": "new\n" });
    expect(
      await h.repositories.parents(remotes[0] as string, head ?? ""),
    ).toEqual([base]);
    // The outcome file is one more output file, its bytes untouched.
    expect(result.output?.files).toContainEqual({
      path: "outcome.json",
      hash: hashOf(outcomeJson),
      size: outcomeJson.length,
    });
    // Repositories before the container; publishing after the output.
    const types = h.eventTypes();
    expect(types.indexOf("run.repositories-prepared")).toBeLessThan(
      types.indexOf("run.container-started"),
    );
    expect(types.slice(types.indexOf("run.output-collected"))).toEqual([
      "run.output-collected",
      "run.repository-pushed",
      "run.pull-request-ready",
      "run.finished",
    ]);
    expect(h.eventsOf("run.repository-pushed")).toMatchObject([
      { service: "web", branch, commit: head },
    ]);
    expect(h.eventsOf("run.pull-request-ready")).toMatchObject([
      { service: "web", number: 1, opened: true },
    ]);
    // Each working tree mounted on its own; Git data never mounted.
    const mounts = h.containers.started()[0]?.mounts ?? [];
    expect(mounts.map((m) => m.target)).toContain("/run/repos/web");
    expect(mounts.find((m) => m.target === "/run/repos/web")).toMatchObject({
      source: `${folder()}/repos/web`,
      readOnly: false,
    });
    expect(
      mounts.find((m) => m.target === "/run/input/repositories.json"),
    ).toMatchObject({ readOnly: true });
    expect(mounts.some((m) => m.source.includes("/git"))).toBe(false);
    expect(h.folders.names()).toEqual([]);
  });

  test("the session reads which repositories it has, where, and their conflicts", async () => {
    const { h, remotes, repositories } = await code(1, { prepare: "update" });
    const remote = remotes[0] as string;
    await repositories.commitOnRemote(remote, branch, { "a.txt": "ours\n" });
    await repositories.commitOnRemote(remote, "main", { "a.txt": "theirs\n" });
    let described: unknown = null;
    h.onSnapshot((call) => {
      if (call === 1)
        described = JSON.parse(
          h.folders.fileText(h.name, "input/repositories.json") ?? "null",
        );
    });
    await h.run();
    expect(described).toEqual({
      branch,
      prepare: "update",
      repositories: [
        {
          service: "web",
          path: "/run/repos/web",
          base: "main",
          branchExisted: true,
          conflicts: ["a.txt"],
        },
      ],
    });
    expect(h.eventsOf("run.repositories-prepared")).toMatchObject([
      { repositories: 1, conflicted: 1 },
    ]);
    // The conflict left marked is committed as the session left it, as a merge.
    expect(h.result().code?.repositories[0]?.pushed).toBe(true);
  });

  test("three repositories with edits in two: only those two are pushed and get a pull request", async () => {
    const { h, remotes } = await code(3);
    edits(h, { web: { "a.txt": "w\n" }, search: { "a.txt": "s\n" } });
    await h.run();
    const reported = h.result().code?.repositories ?? [];
    expect(reported.map((r) => [r.service, r.pushed])).toEqual([
      ["web", true],
      ["api", false],
      ["search", true],
    ]);
    expect(reported[1]).toMatchObject({ pullRequest: null });
    expect(reported[1]?.endCommit).toBe(reported[1]?.startCommit);
    expect(await h.repositories.branches(remotes[1] as string)).toEqual([
      "main",
    ]);
    expect(h.codeHost.calls().map((c) => c.repository)).toEqual([
      remotes[0],
      remotes[2],
    ]);
  });

  test("nothing changed anywhere: no commit pushed, no pull request, and the run succeeds", async () => {
    const { h } = await code(2);
    writesOutput(h);
    await h.run();
    expect(h.result().outcome).toBe("succeeded");
    noPushes(h);
    expect(h.codeHost.calls()).toEqual([]);
    expect(h.result().code?.repositories.map((r) => r.pushed)).toEqual([
      false,
      false,
    ]);
  });

  test("a branch moved after preparation: branch-moved, the remote keeps the newer head, no report (CI-002)", async () => {
    const { h, remotes, repositories } = await code(1);
    const remote = remotes[0] as string;
    edits(h, { web: { "a.txt": "mine\n" } });
    let newer: string | null = null;
    repositories.beforeNextPush(async () => {
      newer = await repositories.commitOnRemote(remote, branch, {
        "x.txt": "x\n",
      });
    });
    await h.run();
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "branch-moved",
      output: null,
    });
    expect("code" in h.result()).toBe(false);
    expect(await repositories.head(remote, branch)).toBe(newer);
    expect(h.eventsOf("run.repository-failed")).toMatchObject([
      { service: "web", phase: "push" },
    ]);
    expect(h.codeHost.calls()).toEqual([]);
  });

  test("two repositories, the first pushed and the second refused: the first push stays and is a fact", async () => {
    const { h, remotes, repositories } = await code(2);
    edits(h, { web: { "a.txt": "w\n" }, api: { "a.txt": "a2\n" } });
    const push = repositories.repositories.push;
    let pushes = 0;
    const customize = (p: RunPorts): RunPorts => ({
      ...p,
      code: p.code && {
        ...p.code,
        repositories: {
          ...p.code.repositories,
          push: async (input) => {
            pushes += 1;
            if (pushes === 2)
              await repositories.commitOnRemote(remotes[1] as string, branch, {
                "y.txt": "y\n",
              });
            return push(input);
          },
        },
      },
    });
    await h.run(customize);
    expect(h.result().diagnostic).toBe("branch-moved");
    expect(h.eventsOf("run.repository-pushed")).toMatchObject([
      { service: "web" },
    ]);
    expect(
      await repositories.head(remotes[0] as string, branch),
    ).not.toBeNull();
  });

  test("a retry that changes nothing opens the pull request an earlier attempt could not", async () => {
    const repositories = createFakeRepositories();
    const codeHost = createFakeCodeHost();
    const first = await code(1, { repositories, codeHost });
    edits(first.h, { web: { "a.txt": "w\n" } });
    codeHost.failNext("GitHub answered 502");
    await first.h.run();
    expect(first.h.result().diagnostic).toBe("code-host-failed");
    expect(first.h.eventsOf("run.repository-failed")).toMatchObject([
      { phase: "pull-request", reason: "GitHub answered 502" },
    ]);
    const pushed = must(
      await repositories.head(first.remotes[0] as string, branch),
    );
    const second = harness({
      request: codeRequest("continue", 2),
      services: [service("web", first.remotes[0] as string)],
      repositories,
      codeHost,
    });
    writesOutput(second);
    await second.run();
    expect(second.result().code?.repositories).toEqual([
      {
        service: "web",
        startCommit: pushed,
        endCommit: pushed,
        pushed: false,
        pullRequest: { number: 1, url: `${first.remotes[0]}/pull/1` },
      },
    ]);
    expect(repositories.pushes()).toHaveLength(1);
  });

  test("a push whose answer is lost after the remote took it: the next attempt prepares from it, pushes nothing again and ensures the pull request", async () => {
    const repositories = createFakeRepositories();
    const first = await code(1, { repositories });
    edits(first.h, { web: { "a.txt": "w\n" } });
    repositories.loseNextPushAnswer();
    await first.h.run();
    expect(first.h.result().diagnostic).toBe("repository-failed");
    const taken = await repositories.head(first.remotes[0] as string, branch);
    expect(taken).not.toBeNull();
    const second = harness({
      request: codeRequest("continue", 2),
      services: [service("web", first.remotes[0] as string)],
      repositories,
    });
    writesOutput(second);
    await second.run();
    expect(second.result().code?.repositories[0]).toMatchObject({
      startCommit: taken,
      endCommit: taken,
      pushed: false,
      pullRequest: { number: 1 },
    });
    expect(repositories.pushes()).toHaveLength(1);
  });

  test("from scratch with no change: the branch is reset to the base, the replaced head is the start, no pull request", async () => {
    const repositories = createFakeRepositories();
    const { h, remotes } = await code(1, {
      repositories,
      prepare: "from-scratch",
    });
    const remote = remotes[0] as string;
    const old = await repositories.commitOnRemote(remote, branch, {
      "old.txt": "o\n",
    });
    const base = must(await repositories.head(remote, "main"));
    writesOutput(h);
    await h.run();
    expect(h.result().code?.repositories).toEqual([
      {
        service: "web",
        startCommit: old,
        endCommit: base,
        pushed: true,
        pullRequest: null,
      },
    ]);
    expect(await repositories.head(remote, branch)).toBe(base);
    expect(h.codeHost.calls()).toEqual([]);
  });

  test("a repository that cannot be prepared: repository-failed, no container, nothing sent", async () => {
    const { h } = await code(2);
    h.repositories.failNext("prepare", "cannot reach the remote");
    await h.run();
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "repository-failed",
    });
    expect(h.containers.started()).toEqual([]);
    expect(h.eventsOf("run.repository-failed")).toMatchObject([
      { service: "web", phase: "prepare", reason: "cannot reach the remote" },
    ]);
    expect(h.folders.names()).toEqual([]);
  });

  test.each([
    ["a cancel", "interrupted", "cancelled"],
    ["the timeout", "failed", "timeout"],
  ] as const)(
    "%s during preparation starts no container",
    async (what, outcome, diagnostic) => {
      const { h } = await code(2);
      const customize = (p: RunPorts): RunPorts => ({
        ...p,
        code: p.code && {
          ...p.code,
          repositories: {
            ...p.code.repositories,
            prepare: async (input) => {
              if (what === "a cancel") h.cancel();
              else h.clock.advance(1800 * 1000);
              return p.code?.repositories.prepare(input) as never;
            },
          },
        },
      });
      await h.run(customize);
      expect(h.result()).toMatchObject({ outcome, diagnostic });
      expect(h.containers.started()).toEqual([]);
      expect(h.repositories.prepared()).toHaveLength(1);
    },
  );

  test("Git metadata in one of two working trees: output-invalid, and no repository is pushed", async () => {
    const { h } = await code(2);
    edits(h, {
      web: { "a.txt": "w\n" },
      api: { "a.txt": "a2\n", "nested/.git/HEAD": "ref\n" },
    });
    await h.run();
    expect(h.result()).toMatchObject({ diagnostic: "output-invalid" });
    noPushes(h);
  });

  test("a working tree's root replaced by a link: output-invalid, nothing pushed", async () => {
    const { h } = await code(1);
    h.onSnapshot(async (call) => {
      if (call === 1)
        await h.repositories.tree.replaceRoot(folder(), "web", "/elsewhere");
    });
    await h.run();
    expect(h.result().diagnostic).toBe("output-invalid");
    noPushes(h);
  });

  describe("nothing is pushed unless the run would succeed (CI-005)", () => {
    test("the main session fails", async () => {
      const { h } = await code(1);
      edits(h, { web: { "a.txt": "w\n" } });
      h.onSnapshot((call) => {
        if (call === 1) h.agent.failMain(h.mainId());
      });
      await h.run();
      expect(h.result().diagnostic).toBe("session-error");
      noPushes(h);
    });

    test("the timeout passes", async () => {
      const { h } = await code(1);
      edits(h, { web: { "a.txt": "w\n" } });
      h.onSnapshot((call) => {
        if (call === 2) h.clock.advance(1800 * 1000);
      });
      await h.run();
      expect(h.result().diagnostic).toBe("timeout");
      noPushes(h);
    });

    test("a cancel arrives during the session", async () => {
      const { h } = await code(1);
      edits(h, { web: { "a.txt": "w\n" } });
      h.onSnapshot((call) => {
        if (call === 2) h.cancel();
      });
      await h.run();
      expect(h.result().diagnostic).toBe("cancelled");
      noPushes(h);
    });

    test("the lease is lost", async () => {
      let lost = false;
      const { h } = await code(1, { leaseLost: () => lost });
      edits(h, { web: { "a.txt": "w\n" } });
      h.onSnapshot((call) => {
        if (call === 2) {
          lost = true;
          h.cancel();
        }
      });
      const end = await h.run();
      expect(end).toMatchObject({ kind: "not-written" });
      noPushes(h);
    });

    test("the output holds a link", async () => {
      const { h } = await code(1);
      edits(h, { web: { "a.txt": "w\n" } });
      h.onSnapshot((call) => {
        if (call === 1)
          h.folders.plant(h.name, "output/files/out.json", { kind: "link" });
      });
      await h.run();
      expect(h.result().diagnostic).toBe("output-invalid");
      noPushes(h);
    });

    test("evidence that could not be stored: runner-failed, and nothing is pushed", async () => {
      const { h } = await code(1);
      edits(h, { web: { "a.txt": "w\n" } });
      let writes = 0;
      const customize = (p: RunPorts): RunPorts => ({
        ...p,
        contentStore: {
          ...p.contentStore,
          // The first write is the evidence; the output's writes succeed.
          write: async (bytes) => {
            writes += 1;
            return writes === 1
              ? { kind: "failed", reason: "store down" }
              : p.contentStore.write(bytes);
          },
        },
      });
      await h.run(customize);
      expect(h.result().diagnostic).toBe("runner-failed");
      noPushes(h);
    });

    test("a cancel during the only push: the push stays, and the run ends cancelled", async () => {
      const { h, repositories } = await code(1);
      edits(h, { web: { "a.txt": "w\n" } });
      const push = repositories.repositories.push;
      const customize = (p: RunPorts): RunPorts => ({
        ...p,
        code: p.code && {
          ...p.code,
          repositories: {
            ...p.code.repositories,
            push: async (input) => {
              const done = await push(input);
              h.cancel();
              return done;
            },
          },
        },
      });
      await h.run(customize);
      expect(h.result()).toMatchObject({
        outcome: "interrupted",
        diagnostic: "cancelled",
      });
      expect("code" in h.result()).toBe(false);
      expect(h.eventsOf("run.repository-pushed")).toHaveLength(1);
    });

    test("a cancel between two pushes: the first finishes, the second never starts", async () => {
      const { h, repositories } = await code(2);
      edits(h, { web: { "a.txt": "w\n" }, api: { "a.txt": "a2\n" } });
      const push = repositories.repositories.push;
      const customize = (p: RunPorts): RunPorts => ({
        ...p,
        code: p.code && {
          ...p.code,
          repositories: {
            ...p.code.repositories,
            push: async (input) => {
              const done = await push(input);
              h.cancel();
              return done;
            },
          },
        },
      });
      await h.run(customize);
      expect(h.result()).toMatchObject({
        outcome: "interrupted",
        diagnostic: "cancelled",
      });
      expect(repositories.pushes().map((p) => p.repository)).toHaveLength(1);
      expect(h.eventsOf("run.repository-pushed")).toHaveLength(1);
    });
  });

  describe("refused code requests start nothing", () => {
    const refusedWith = async (
      options: HarnessOptions,
    ): Promise<readonly string[]> => {
      const h = harness({ request: codeRequest(), ...options });
      const end = await h.run();
      if (end.kind !== "refused") throw new Error(end.kind);
      expect(h.containers.started()).toEqual([]);
      expect(h.repositories.prepared()).toEqual([]);
      return end.problems;
    };

    test("a Runner without a code configuration", async () => {
      expect(
        await refusedWith({
          codeConfigured: false,
          services: [service("web", "fake://x")],
        }),
      ).toEqual([
        "code: this Runner has no code configuration, so it runs no code session",
      ]);
    });

    test("a workspace with no service", async () => {
      expect(await refusedWith({ services: [] })).toEqual([
        "code: the workspace's services/ declares no service",
      ]);
    });

    test("a branch that is a service's base branch (CI-001)", async () => {
      const h = harness({
        request: makeRequest({
          code: { branch: "main", prepare: "continue" },
        } as Partial<StepRequest>),
        services: [service("web", "fake://x")],
      });
      const end = await h.run();
      expect(end).toMatchObject({
        kind: "refused",
        problems: [
          expect.stringContaining("is the base branch of the service web"),
        ],
      });
      expect(h.repositories.pushes()).toEqual([]);
    });
  });
});

describe("runStep: a request without code runs as before (CI-004)", () => {
  test("no repository prepared, the same mounts, no code report", async () => {
    const plain = harness();
    writesOutput(plain);
    await plain.run();
    const repositories: FakeRepositories = plain.repositories;
    expect(repositories.prepared()).toEqual([]);
    expect("code" in plain.result()).toBe(false);
    expect(
      (plain.containers.started()[0]?.mounts ?? []).map((m) => m.target),
    ).toEqual([
      "/run/versions",
      "/run/workspace",
      "/run/input/input.json",
      "/run/output",
      "/run/secrets/ai-providers",
    ]);
    expect(plain.eventTypes()).not.toContain("run.repositories-prepared");
  });
});
