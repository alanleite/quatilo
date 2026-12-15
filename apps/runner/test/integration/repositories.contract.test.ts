// The Repositories contract on real Git (specs/015-runner-repositories): local
// bare repositories stand for the remotes, so no test reaches a network code
// host. The checks after the suite look at what only the real adapter can
// leave: Git metadata in a working tree, and the token in the run folder.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { createGitRepositories } from "../../src/adapters/git-repositories.ts";
import { commitAuthor } from "../../src/domain/code.ts";
import {
  type RepositoriesHarness,
  repositoriesSuite,
} from "../../src/testing/repositories.contract.ts";
import { startGitHubStandIn } from "./github-stand-in.ts";
import { integrationFile } from "./setup.ts";

const file = integrationFile("repositories", { containers: false });
setDefaultTimeout(30_000);
const token = "quatilo-test-token-not-a-secret-4f2a";

/** Git for the test's own remotes, free of the machine's configuration. */
function git(
  args: readonly string[],
  cwd?: string,
  input?: string | Uint8Array,
): string {
  const ran = spawnSync("git", args, {
    cwd,
    input,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    },
  });
  if (ran.status !== 0)
    throw new Error(`git ${args.join(" ")}: ${ran.stderr || ran.stdout}`);
  return ran.stdout;
}

const write = (path: string, text: string | null) => {
  if (text === null) return rmSync(path, { force: true });
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

function walk(root: string, relative = ""): string[] {
  return readdirSync(join(root, relative), { withFileTypes: true }).flatMap(
    (entry) => {
      const path = relative === "" ? entry.name : `${relative}/${entry.name}`;
      if (entry.isSymbolicLink())
        return [`${path} -> ${readlinkSync(join(root, path))}`];
      if (entry.isDirectory()) return walk(root, path);
      return [path];
    },
  );
}

let counter = 0;
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function harness(): RepositoriesHarness {
  const root = mkdtempSync(join(file.folder(), "h-"));
  roots.push(root);
  const tokenFile = join(root, "token");
  writeFileSync(tokenFile, `${token}\n`);
  const tree = (folder: string, service: string, path = "") =>
    join(folder, "repos", service, path);
  const scratch = () => mkdtempSync(join(root, "work-"));
  return {
    repositories: createGitRepositories({
      cacheFolder: join(root, "cache"),
      tokenFile,
      author: commitAuthor("test"),
    }),
    remote: async (files, base = "main") => {
      counter += 1;
      const bare = join(root, "remotes", `r${counter}`, "acme", "shop.git");
      mkdirSync(bare, { recursive: true });
      git(["init", "--bare", "-q", `--initial-branch=${base}`, bare]);
      const work = scratch();
      git(["init", "-q", `--initial-branch=${base}`, work]);
      for (const [path, text] of Object.entries(files))
        write(join(work, path), text);
      git(["add", "-A"], work);
      git(["commit", "-q", "-m", "start"], work);
      git(["push", "-q", bare, base], work);
      return bare;
    },
    commitOnRemote: async (remote, branch, files, from = "main") => {
      const work = join(scratch(), "w");
      git(["clone", "-q", remote, work]);
      const exists =
        git(["ls-remote", remote, `refs/heads/${branch}`]).trim() !== "";
      git(
        exists
          ? ["checkout", "-q", branch]
          : ["checkout", "-q", "-b", branch, `origin/${from}`],
        work,
      );
      for (const [path, text] of Object.entries(files))
        write(join(work, path), text);
      git(["add", "-A"], work);
      git(["commit", "-q", "-m", `on ${branch}`], work);
      git(["push", "-q", "origin", `HEAD:refs/heads/${branch}`], work);
      return git(["rev-parse", "HEAD"], work).trim();
    },
    head: async (remote, branch) => {
      const ran = spawnSync(
        "git",
        [
          `--git-dir=${remote}`,
          "rev-parse",
          "--verify",
          "-q",
          `refs/heads/${branch}`,
        ],
        { encoding: "utf8" },
      );
      return ran.status === 0 ? ran.stdout.trim() : null;
    },
    branches: async (remote) =>
      git([
        `--git-dir=${remote}`,
        "for-each-ref",
        "--format=%(refname:short)",
        "refs/heads",
      ])
        .split("\n")
        .filter((b) => b !== "")
        .toSorted(),
    filesAt: async (remote, commit) =>
      Object.fromEntries(
        git([`--git-dir=${remote}`, "ls-tree", "-r", "-z", commit])
          .split("\0")
          .filter((l) => l !== "")
          .map((line) => {
            const [meta = "", path = ""] = line.split("\t");
            const [mode, , sha = ""] = meta.split(" ");
            const text = git([`--git-dir=${remote}`, "cat-file", "blob", sha]);
            return [path, mode === "120000" ? { link: text } : text] as const;
          }),
      ),
    parents: async (remote, commit) =>
      git([`--git-dir=${remote}`, "rev-list", "--parents", "-n", "1", commit])
        .trim()
        .split(" ")
        .slice(1),
    folder: async () => mkdtempSync(join(root, "run-")),
    hostFolder: async (files) => {
      const folder = mkdtempSync(join(root, "host-"));
      for (const [path, text] of Object.entries(files))
        write(join(folder, path), text);
      return folder;
    },
    tree: {
      write: async (folder, service, path, text) =>
        write(tree(folder, service, path), text),
      read: async (folder, service, path) => {
        try {
          return readFileSync(tree(folder, service, path), "utf8");
        } catch {
          return null;
        }
      },
      list: async (folder, service) => walk(tree(folder, service)).toSorted(),
      link: async (folder, service, path, target) =>
        symlinkSync(target, tree(folder, service, path)),
      folder: async (folder, service, path) => {
        mkdirSync(tree(folder, service, path), { recursive: true });
      },
      replaceRoot: async (folder, service, target) => {
        renameSync(tree(folder, service), `${tree(folder, service)}-moved`);
        symlinkSync(target, tree(folder, service));
      },
    },
    runFolderText: async (folder) =>
      walk(folder)
        .filter((p) => !p.includes(" -> "))
        .map((p) => readFileSync(join(folder, p), "latin1"))
        .join("\n"),
    unreachable: join(root, "nowhere", "missing.git"),
  };
}

repositoriesSuite("git with local bare repositories", async () => harness());

test.each([
  "verified",
  "new branch",
  "merge",
  "blob mismatch",
  "tree mismatch",
  "wrong commit tree",
  "wrong parents",
  "unsigned",
  "missing commit",
  "concurrent rewind",
  "lost reply",
  "no change",
  "empty fast-forward",
  "non-fast-forward",
  "HTTP 401",
  "HTTP 403",
  "HTTP 404",
  "HTTP 422",
  "HTTP 500",
  "HTTP 503",
] as const)("GitHub App signing: %s", async (scenario) => {
  const h = harness();
  const remote = await h.remote({ "delete.txt": "old", "keep.txt": "keep" });
  const folder = await h.folder();
  const branch = "quatilo/signed";
  const oldHead = await h.head(remote, "main");
  const empty = scenario === "no change" || scenario === "empty fast-forward";
  const fromScratch =
    scenario === "non-fast-forward" || scenario === "empty fast-forward";
  const expected =
    scenario === "new branch"
      ? null
      : scenario === "empty fast-forward"
        ? oldHead
        : await h.commitOnRemote(remote, branch, { "branch.txt": "branch" });
  if (scenario === "empty fast-forward")
    git([`--git-dir=${remote}`, "branch", branch, "main"]);
  const base =
    scenario === "merge" || scenario === "empty fast-forward"
      ? await h.commitOnRemote(remote, "main", { "base.txt": "base" })
      : oldHead;
  const at = `--git-dir=${remote}`;
  const hostGit = (args: readonly string[], input?: string | Uint8Array) =>
    git([at, ...args], undefined, input).trim();
  const refusedWith = Number(/^HTTP (\d+)$/.exec(scenario)?.[1] ?? 0);
  const message = "prepare exactly these files";
  let detached: string | undefined;
  const standIn = startGitHubStandIn({
    gitDatabase: async (request) => {
      expect(request.method).toBe("POST");
      expect(request.headers.get("authorization")).toBe(`Bearer ${token}`);
      expect(await h.head(remote, branch)).toBe(expected);
      const endpoint = new URL(request.url).pathname;
      const body = await request.json();
      const reply = (value: unknown) => Response.json(value, { status: 201 });
      if (endpoint === "/repos/acme/shop/git/blobs") {
        expect(body.encoding).toBe("base64");
        const sha = hostGit(
          ["hash-object", "-w", "--stdin"],
          Buffer.from(body.content, "base64"),
        );
        return reply({ sha: scenario === "blob mismatch" ? oldHead : sha });
      }
      if (endpoint === "/repos/acme/shop/git/trees") {
        hostGit(["read-tree", body.base_tree]);
        const index = body.tree
          .map(
            (change: { mode: string; sha: string | null; path: string }) =>
              `${change.sha === null ? "0" : change.mode} ${change.sha ?? "0".repeat(40)}\t${change.path}\0`,
          )
          .join("");
        hostGit(["update-index", "-z", "--index-info"], index);
        const sha = hostGit(["write-tree"]);
        return reply({ sha: scenario === "tree mismatch" ? oldHead : sha });
      }
      expect(endpoint).toBe("/repos/acme/shop/git/commits");
      const parents =
        scenario === "merge" ? [expected, base] : [expected ?? base];
      expect(body).toEqual({
        message,
        tree: expect.stringMatching(/^[0-9a-f]{40}$/),
        parents,
      });
      if (refusedWith > 0)
        return Response.json({ message: "refused" }, { status: refusedWith });
      detached =
        scenario === "missing commit"
          ? "f".repeat(40)
          : hostGit([
              "commit-tree",
              body.tree,
              ...body.parents.flatMap((parent: string) => ["-p", parent]),
              "-m",
              body.message,
            ]);
      return reply({
        sha: detached,
        tree: { sha: scenario === "wrong commit tree" ? oldHead : body.tree },
        parents: (scenario === "wrong parents" ? [oldHead] : parents).map(
          (sha) => ({ sha }),
        ),
        verification:
          scenario === "unsigned"
            ? { verified: false, reason: "unsigned" }
            : { verified: true, reason: "valid" },
      });
    },
  });
  let invalidations = 0;
  const gitOptions = {
    cacheFolder: join(folder, "cache"),
    apiUrl: standIn.url,
    credential: {
      get: async () => ({ token }),
      invalidate() {
        invalidations += 1;
      },
    },
    author: commitAuthor("test"),
  };
  const repositories = createGitRepositories(gitOptions);
  const signal = new AbortController().signal;
  const run = { folder, service: "web", signal };
  const openPull = async () =>
    fetch(`${standIn.url}/repos/acme/shop/pulls`, {
      method: "POST",
      body: JSON.stringify({ head: branch, base: "main", title: "open" }),
    });
  try {
    if (refusedWith > 0) expect((await openPull()).status).toBe(201);
    expect(
      await repositories.prepare({
        folder,
        target: {
          service: "web",
          repository: remote,
          base: "main",
          signedCommits: true,
        },
        branch,
        prepare:
          scenario === "merge"
            ? "update"
            : fromScratch
              ? "from-scratch"
              : "continue",
        signal,
      }),
    ).toMatchObject({ kind: "prepared", branchHead: expected, baseHead: base });
    if (!empty) await h.tree.write(folder, "web", "delete.txt", null);
    if (scenario !== "merge" && !empty) {
      const binary = join(folder, "repos", "web", "binary-\u00e9");
      writeFileSync(binary, Uint8Array.of(0, 255, 13, 128));
      chmodSync(binary, 0o755);
      await h.tree.link(folder, "web", "link", "binary-\u00e9");
    }
    const result = await repositories.commit({
      ...run,
      message,
      sign: { repository: remote, expected },
    });
    expect(await h.head(remote, branch)).toBe(expected);
    expect(await h.branches(remote)).toEqual(
      expected === null ? ["main"] : ["main", branch],
    );
    if (scenario === "no change") {
      if (expected === null) throw new Error("artifact head is missing");
      expect(result).toEqual({
        kind: "unchanged",
        head: expected,
        ahead: true,
      });
      expect(standIn.requests()).toEqual([]);
      return;
    }
    if (scenario === "empty fast-forward") {
      expect(result).toMatchObject({
        kind: "failed",
        reason: expect.stringContaining("no new commit to sign"),
      });
      expect(standIn.requests()).toEqual([]);
      return;
    }
    if (scenario === "non-fast-forward") {
      expect(result).toMatchObject({
        kind: "failed",
        reason: expect.stringContaining("fast-forward"),
      });
      expect(standIn.requests()).toEqual([]);
      return;
    }
    if (refusedWith > 0) {
      expect(result).toEqual({
        kind: "failed",
        reason: `GitHub's Git Database API answered HTTP ${refusedWith} to commits`,
      });
      expect(invalidations).toBe(refusedWith === 401 ? 1 : 0);
      expect(
        standIn.requests().map((r) => `${r.method} ${r.path.split("/").pop()}`),
      ).toEqual([
        "POST pulls",
        "POST blobs",
        "POST blobs",
        "POST trees",
        "POST commits",
      ]);
      expect(standIn.pulls("acme", "shop")).toEqual([
        { number: 1, head: branch, base: "main" },
      ]);
      return;
    }
    if (
      scenario !== "verified" &&
      scenario !== "new branch" &&
      scenario !== "merge" &&
      scenario !== "concurrent rewind" &&
      scenario !== "lost reply"
    ) {
      expect(result.kind).toBe("failed");
      return;
    }
    expect(result.kind).toBe("committed");
    if (result.kind !== "committed") throw new Error(JSON.stringify(result));
    if (detached === undefined)
      throw new Error("no detached commit was created");
    expect(result.head).toBe(detached);
    const local = `--git-dir=${join(folder, "git", "web")}`;
    const shape = ["show", "-s", "--format=%T%n%P"];
    expect(hostGit([...shape, result.head])).toBe(
      git([local, ...shape, "HEAD"]).trim(),
    );
    expect(git([local, "rev-parse", "HEAD"]).trim()).not.toBe(result.head);

    const push = (adapter = repositories) =>
      adapter.push({
        ...run,
        repository: remote,
        branch,
        commit: result.head,
        expected,
        signed: true,
      });
    if (scenario === "concurrent rewind") {
      if (oldHead === null || expected === null)
        throw new Error("missing head");
      hostGit(["update-ref", `refs/heads/${branch}`, oldHead, expected]);
      expect(await push()).toEqual({ kind: "moved" });
      expect(await h.head(remote, branch)).toBe(oldHead);
      return;
    }
    if (scenario === "lost reply") {
      const realGit = Bun.which("git");
      if (realGit === null) throw new Error("git is missing");
      const bin = join(folder, "bin");
      const log = join(folder, "lost-push");
      mkdirSync(bin);
      writeFileSync(
        join(bin, "git"),
        `#!/bin/sh
case " $* " in
  *" push "*) "${realGit}" "$@" || exit $?; echo push >> "${log}"; exit 1 ;;
esac
exec "${realGit}" "$@"
`,
        { mode: 0o700 },
      );
      const path = process.env.PATH;
      try {
        process.env.PATH = `${bin}:${path ?? ""}`;
        expect(await push(createGitRepositories(gitOptions))).toEqual({
          kind: "pushed",
        });
        expect(readFileSync(log, "utf8")).toBe("push\n");
      } finally {
        if (path === undefined) delete process.env.PATH;
        else process.env.PATH = path;
      }
    } else {
      expect(await push()).toEqual({ kind: "pushed" });
    }
    expect(await h.head(remote, branch)).toBe(result.head);
    expect(await h.head(remote, "main")).toBe(base);
  } finally {
    await standIn.stop();
  }
});

test("signed code refuses token-file mode; the same service remains readable", async () => {
  const h = harness();
  const repository = await h.remote({ "a.txt": "keep" });
  const input = {
    folder: await h.folder(),
    target: {
      service: "web",
      repository,
      base: "main",
      signedCommits: true as const,
    },
    prepare: "from-scratch" as const,
    signal: new AbortController().signal,
  };
  expect(
    await h.repositories.prepare({ ...input, branch: "quatilo/signed" }),
  ).toMatchObject({
    kind: "failed",
    reason: expect.stringContaining("GitHub App"),
  });
  expect(
    await h.repositories.prepare({ ...input, branch: "main" }),
  ).toMatchObject({ kind: "prepared" });
});

test("App mode rejects other remote identities and fails closed before Git on credential failure", async () => {
  const h = harness();
  const folder = await h.folder();
  let calls = 0;
  const repositories = createGitRepositories({
    cacheFolder: join(folder, "cache"),
    author: commitAuthor("test"),
    credential: {
      async get() {
        calls++;
        return { failed: "credential unavailable" };
      },
      invalidate() {},
    },
  });
  for (const repository of [
    "git@github.com:acme/shop.git",
    "https://github.com.evil.example/acme/shop.git",
    "https://github.com@evil.example/acme/shop.git",
    "http://github.com/acme/shop.git",
  ]) {
    const result = await repositories.prepare({
      folder,
      target: { service: "web", repository, base: "main" },
      branch: "quatilo/art-9",
      prepare: "continue",
      signal: new AbortController().signal,
    });
    expect(result.kind).toBe("failed");
  }
  expect(calls).toBe(0);
  const result = await repositories.prepare({
    folder,
    target: {
      service: "web",
      repository: "https://github.com/acme/shop.git",
      base: "main",
    },
    branch: "quatilo/art-9",
    prepare: "continue",
    signal: new AbortController().signal,
  });
  expect(result).toEqual({ kind: "failed", reason: "credential unavailable" });
  expect(calls).toBe(1);
});

test("each remote Git command gets a fresh App credential only through its environment", async () => {
  const h = harness();
  const folder = await h.folder();
  const bin = join(folder, "fake-bin");
  const callsFile = join(folder, "git-calls");
  mkdirSync(bin);
  const executable = join(bin, "git");
  writeFileSync(
    executable,
    `#!/bin/sh
printf '%s|%s|%s\\n' "$*" "\${GIT_CONFIG_KEY_0-}" "\${GIT_CONFIG_VALUE_0-}" >> ${JSON.stringify(callsFile)}
case "$*" in
  *ls-remote*) printf 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\\trefs/heads/main\\n' ;;
  *"init --bare"*) for last do :; done; mkdir -p "$last" ;;
  *fetch*) exit 0 ;;
  *rev-parse*) exit 1 ;;
esac
`,
  );
  chmodSync(executable, 0o700);
  const previousPath = process.env.PATH;
  let count = 0;
  try {
    process.env.PATH = `${bin}:/usr/bin:/bin`;
    const repositories = createGitRepositories({
      cacheFolder: join(folder, "cache"),
      author: commitAuthor("test"),
      credential: {
        async get() {
          count++;
          return { token: `sentinel-${count}` };
        },
        invalidate() {},
      },
    });
    const result = await repositories.prepare({
      folder,
      target: {
        service: "web",
        repository: "https://github.com/acme/shop.git",
        base: "main",
      },
      branch: "quatilo/art-9",
      prepare: "continue",
      signal: new AbortController().signal,
    });
    expect(result.kind).toBe("failed");
    expect(
      await repositories.push({
        folder,
        service: "web",
        repository: "https://github.com/acme/shop.git",
        branch: "quatilo/art-9",
        commit: "b".repeat(40),
        expected: null,
        signal: new AbortController().signal,
      }),
    ).toEqual({ kind: "pushed" });
    const lines = readFileSync(callsFile, "utf8").trim().split("\n");
    const list = lines.find((line) => line.includes("ls-remote")) ?? "";
    const fetch = lines.find((line) => line.includes("fetch")) ?? "";
    const push = lines.find((line) => line.includes(" push ")) ?? "";
    expect(count).toBe(3);
    expect(list).toContain(
      Buffer.from("x-access-token:sentinel-1").toString("base64"),
    );
    expect(fetch).toContain(
      Buffer.from("x-access-token:sentinel-2").toString("base64"),
    );
    expect(push).toContain(
      Buffer.from("x-access-token:sentinel-3").toString("base64"),
    );
    expect(list.split("|")[0]).not.toContain("sentinel");
    expect(fetch.split("|")[0]).not.toContain("sentinel");
    expect(push.split("|")[0]).not.toContain("sentinel");
    expect(list).toContain("http.followRedirects=false");
    expect(fetch).toContain("http.followRedirects=false");
    expect(push).toContain("http.followRedirects=false");
  } finally {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
  }
});

test.each(["ls-remote", "fetch", "push"] as const)(
  "App %s failures invalidate credentials, redact diagnostics and do not replay",
  async (phase) => {
    const h = harness();
    const folder = await h.folder();
    const bin = join(folder, "fake-bin");
    const calls = join(folder, "calls");
    mkdirSync(bin);
    const executable = join(bin, "git");
    writeFileSync(
      executable,
      `#!/bin/sh
printf '%s\\n' "$*" >> ${JSON.stringify(calls)}
case "$*" in
  *"${phase}"*) printf 'HTTP 401 secret-from-git\\n' >&2; exit 1 ;;
  *ls-remote*) printf 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\\trefs/heads/main\\n' ;;
  *"init --bare"*) for last do :; done; mkdir -p "$last" ;;
esac
`,
    );
    chmodSync(executable, 0o700);
    const previousPath = process.env.PATH;
    let invalidated = 0;
    try {
      process.env.PATH = `${bin}:/usr/bin:/bin`;
      const repositories = createGitRepositories({
        cacheFolder: join(folder, "cache"),
        author: commitAuthor("test"),
        credential: {
          async get() {
            return { token: "secret-from-git" };
          },
          invalidate() {
            invalidated++;
          },
        },
      });
      const repository = "https://github.com/acme/shop.git";
      const result =
        phase === "push"
          ? await repositories.push({
              folder,
              service: "web",
              repository,
              branch: "quatilo/art-9",
              commit: "b".repeat(40),
              expected: null,
              signal: new AbortController().signal,
            })
          : await repositories.prepare({
              folder,
              target: { service: "web", repository, base: "main" },
              branch: "quatilo/art-9",
              prepare: "continue",
              signal: new AbortController().signal,
            });
      expect(result.kind).toBe("failed");
      expect(JSON.stringify(result)).not.toContain("secret-from-git");
      expect(JSON.stringify(result)).toContain(repository);
      expect(invalidated).toBe(1);
      expect(
        readFileSync(calls, "utf8")
          .split("\n")
          .filter((line) => line.includes(phase)),
      ).toHaveLength(1);
    } finally {
      if (previousPath === undefined) delete process.env.PATH;
      else process.env.PATH = previousPath;
    }
  },
);

test("a prepared run folder holds no .git in a working tree and no token anywhere; the Git data sits apart (CI-003)", async () => {
  const h = harness();
  const remote = await h.remote({ "a.txt": "a\n", "src/b.ts": "b\n" });
  const folder = await h.folder();
  const prepared = await h.repositories.prepare({
    folder,
    target: { service: "web", repository: remote, base: "main" },
    branch: "quatilo/art-9",
    prepare: "continue",
    signal: new AbortController().signal,
  });
  expect(prepared.kind).toBe("prepared");
  const inTree = walk(join(folder, "repos")).sort();
  expect(inTree).toEqual(["web/a.txt", "web/src/b.ts"]);
  expect(inTree.some((p) => p.toLowerCase().includes(".git"))).toBe(false);
  expect(lstatSync(join(folder, "git", "web", "HEAD")).isFile()).toBe(true);
  expect(await h.runFolderText(folder)).not.toContain(token);
});
