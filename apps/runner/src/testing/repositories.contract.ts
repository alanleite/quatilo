// The Repositories contract (specs/015-runner-repositories, research R4 to
// R10): run on the in-memory fake and, in test/integration, on real Git with
// local bare repositories standing for the remotes. Every test owns its
// remotes and run folders, so the suite needs no network and no code host.
import { describe, expect, test } from "bun:test";
import type { PrepareMode, Target } from "../domain/code.ts";
import type { Repositories } from "../ports.ts";

/** A remote's file: its text, or a symbolic link's target. */
export type RemoteEntry = string | Readonly<{ link: string }>;

export type RepositoriesHarness = Readonly<{
  repositories: Repositories;
  /** A new remote whose base branch holds these files; its address. */
  remote: (
    files: Readonly<Record<string, string>>,
    base?: string,
  ) => Promise<string>;
  /**
   * A commit on a remote's branch, created from `from` (the base by default)
   * when absent; `null` deletes a file. Returns the new head.
   */
  commitOnRemote: (
    remote: string,
    branch: string,
    files: Readonly<Record<string, string | null>>,
    from?: string,
  ) => Promise<string>;
  /** A branch's head on a remote, or null. */
  head: (remote: string, branch: string) => Promise<string | null>;
  /** Every branch of a remote. */
  branches: (remote: string) => Promise<readonly string[]>;
  /** The files of a commit on a remote. */
  filesAt: (
    remote: string,
    commit: string,
  ) => Promise<Readonly<Record<string, RemoteEntry>>>;
  /** A commit's parents on a remote. */
  parents: (remote: string, commit: string) => Promise<readonly string[]>;
  /** A new run folder's absolute path. */
  folder: () => Promise<string>;
  /** A folder on the machine, outside every run folder, holding these files. */
  hostFolder: (files: Readonly<Record<string, string>>) => Promise<string>;
  /** What a session does in a working tree. */
  tree: Readonly<{
    write: (
      folder: string,
      service: string,
      path: string,
      text: string | null,
    ) => Promise<void>;
    read: (
      folder: string,
      service: string,
      path: string,
    ) => Promise<string | null>;
    /** Every file and link in the working tree, sorted; links end in ` -> <target>`. */
    list: (folder: string, service: string) => Promise<readonly string[]>;
    link: (
      folder: string,
      service: string,
      path: string,
      target: string,
    ) => Promise<void>;
    folder: (folder: string, service: string, path: string) => Promise<void>;
    /** Replaces the working tree's root with a link to `target`. */
    replaceRoot: (
      folder: string,
      service: string,
      target: string,
    ) => Promise<void>;
  }>;
  /** Everything under the run folder's Git data and working trees, as text, to look for the token. */
  runFolderText: (folder: string) => Promise<string>;
  /** A remote address that cannot be reached. */
  unreachable: string;
}>;

const signal = new AbortController().signal;

const target = (
  repository: string,
  service = "web",
  base = "main",
): Target => ({
  service,
  repository,
  base,
});

const branch = "quatilo/art-1";

export function repositoriesSuite(
  name: string,
  setup: () => Promise<RepositoriesHarness>,
) {
  describe(`repositories contract: ${name}`, () => {
    const prepared = async (
      h: RepositoriesHarness,
      remote: string,
      prepare: PrepareMode = "continue",
      folder?: string,
    ) => {
      const at = folder ?? (await h.folder());
      const result = await h.repositories.prepare({
        folder: at,
        target: target(remote),
        branch,
        prepare,
        signal,
      });
      if (result.kind !== "prepared")
        throw new Error(`not prepared: ${result.reason}`);
      return { folder: at, result };
    };

    const commit = (h: RepositoriesHarness, folder: string) =>
      h.repositories.commit({
        folder,
        service: "web",
        message: "implement: run r, attempt 1\n",
        signal,
      });

    test("an absent branch is prepared from the base's head, with no Git metadata in the working tree", async () => {
      const h = await setup();
      const remote = await h.remote({
        "README.md": "base\n",
        "src/a.ts": "a\n",
      });
      const base = await h.head(remote, "main");
      const { folder, result } = await prepared(h, remote);
      expect(result).toEqual({
        kind: "prepared",
        ...target(remote),
        branchHead: null,
        baseHead: base ?? "",
        conflicts: [],
      });
      expect(await h.tree.list(folder, "web")).toEqual([
        "README.md",
        "src/a.ts",
      ]);
    });

    test("an existing branch is prepared from its head", async () => {
      const h = await setup();
      const remote = await h.remote({ "README.md": "base\n" });
      const head = await h.commitOnRemote(remote, branch, {
        "feature.txt": "f\n",
      });
      const { folder, result } = await prepared(h, remote);
      expect(result.branchHead).toBe(head);
      expect(await h.tree.read(folder, "web", "feature.txt")).toBe("f\n");
    });

    test("read preparation checks out the current base without Git metadata", async () => {
      const h = await setup();
      const remote = await h.remote({ "README.md": "old\n" });
      const base = await h.commitOnRemote(remote, "main", {
        "README.md": "new\n",
      });
      const folder = await h.folder();
      const result = await h.repositories.prepare({
        folder,
        target: target(remote),
        branch: "main",
        prepare: "from-scratch",
        signal,
      });
      expect(result).toMatchObject({ kind: "prepared", baseHead: base });
      expect(await h.tree.list(folder, "web")).toEqual(["README.md"]);
      expect(await h.tree.read(folder, "web", "README.md")).toBe("new\n");
    });

    test("read preparation refuses an unreachable remote or missing base", async () => {
      const h = await setup();
      const remote = await h.remote({ "README.md": "base\n" });
      for (const entry of [
        target(h.unreachable),
        target(remote, "web", "missing"),
      ]) {
        const result = await h.repositories.prepare({
          folder: await h.folder(),
          target: entry,
          branch: entry.base,
          prepare: "from-scratch",
          signal,
        });
        expect(result.kind).toBe("failed");
      }
    });

    test("from scratch prepares the base's files and still records the branch's head", async () => {
      const h = await setup();
      const remote = await h.remote({ "README.md": "base\n" });
      const head = await h.commitOnRemote(remote, branch, {
        "feature.txt": "f\n",
      });
      const { folder, result } = await prepared(h, remote, "from-scratch");
      expect(result.branchHead).toBe(head);
      expect(await h.tree.list(folder, "web")).toEqual(["README.md"]);
    });

    test("an update merges a moved base cleanly, and the commit concludes the merge with two parents", async () => {
      const h = await setup();
      const remote = await h.remote({ "a.txt": "a\n", "b.txt": "b\n" });
      const head = await h.commitOnRemote(remote, branch, { "a.txt": "A\n" });
      const base = await h.commitOnRemote(remote, "main", { "b.txt": "B\n" });
      const { folder, result } = await prepared(h, remote, "update");
      expect(result).toMatchObject({
        branchHead: head,
        baseHead: base,
        conflicts: [],
      });
      expect(await h.tree.read(folder, "web", "a.txt")).toBe("A\n");
      expect(await h.tree.read(folder, "web", "b.txt")).toBe("B\n");
      const done = await commit(h, folder);
      if (done.kind !== "committed") throw new Error(done.kind);
      expect(done.ahead).toBe(true);
      expect(
        await h.repositories.push({
          folder,
          service: "web",
          repository: remote,
          branch,
          commit: done.head,
          expected: head,
          signal,
        }),
      ).toEqual({ kind: "pushed" });
      expect(await h.parents(remote, done.head)).toEqual([head, base]);
    });

    test("an update with a conflict leaves it marked and names the file; the session's resolution is committed", async () => {
      const h = await setup();
      const remote = await h.remote({ "c.txt": "start\n" });
      const head = await h.commitOnRemote(remote, branch, {
        "c.txt": "ours\n",
      });
      const base = await h.commitOnRemote(remote, "main", {
        "c.txt": "theirs\n",
      });
      const { folder, result } = await prepared(h, remote, "update");
      expect(result.conflicts).toEqual(["c.txt"]);
      const text = (await h.tree.read(folder, "web", "c.txt")) ?? "";
      for (const part of ["<<<<<<<", "ours", "theirs", ">>>>>>>"])
        expect(text).toContain(part);
      await h.tree.write(folder, "web", "c.txt", "resolved\n");
      const done = await commit(h, folder);
      if (done.kind !== "committed") throw new Error(done.kind);
      await h.repositories.push({
        folder,
        service: "web",
        repository: remote,
        branch,
        commit: done.head,
        expected: head,
        signal,
      });
      expect(await h.parents(remote, done.head)).toEqual([head, base]);
      expect((await h.filesAt(remote, done.head))["c.txt"]).toBe("resolved\n");
    }, 30_000);

    test("an update on a branch that already holds the base, or on an absent branch, merges nothing", async () => {
      const h = await setup();
      const remote = await h.remote({ "a.txt": "a\n" });
      const head = await h.commitOnRemote(remote, branch, { "a.txt": "A\n" });
      const up = await prepared(h, remote, "update");
      expect(up.result.conflicts).toEqual([]);
      expect(await commit(h, up.folder)).toEqual({
        kind: "unchanged",
        head,
        ahead: true,
      });
      const other = await h.remote({ "a.txt": "a\n" });
      const absent = await prepared(h, other, "update");
      expect(absent.result.branchHead).toBeNull();
      expect(await commit(h, absent.folder)).toEqual({
        kind: "unchanged",
        head: absent.result.baseHead,
        ahead: false,
      });
    });

    test("a commit holds added, changed and deleted files, keeps a link as a link, and leaves ignored files out", async () => {
      const h = await setup();
      const remote = await h.remote({
        ".gitignore": "ignored/\n*.log\n",
        "keep.txt": "keep\n",
        "change.txt": "old\n",
        "gone.txt": "gone\n",
      });
      const { folder, result } = await prepared(h, remote);
      await h.tree.write(folder, "web", "src/new.ts", "new\n");
      await h.tree.write(folder, "web", "change.txt", "new\n");
      await h.tree.write(folder, "web", "gone.txt", null);
      await h.tree.link(folder, "web", "latest", "keep.txt");
      await h.tree.write(folder, "web", "ignored/dep.js", "dep\n");
      await h.tree.write(folder, "web", "debug.log", "log\n");
      const done = await commit(h, folder);
      if (done.kind !== "committed") throw new Error(done.kind);
      expect(done.ahead).toBe(true);
      expect(
        await h.repositories.push({
          folder,
          service: "web",
          repository: remote,
          branch,
          commit: done.head,
          expected: null,
          signal,
        }),
      ).toEqual({ kind: "pushed" });
      expect(await h.head(remote, branch)).toBe(done.head);
      expect(await h.parents(remote, done.head)).toEqual([result.baseHead]);
      expect(await h.filesAt(remote, done.head)).toEqual({
        ".gitignore": "ignored/\n*.log\n",
        "change.txt": "new\n",
        "keep.txt": "keep\n",
        latest: { link: "keep.txt" },
        "src/new.ts": "new\n",
      });
    });

    test("nothing changed: unchanged, at the head it was prepared from", async () => {
      const h = await setup();
      const remote = await h.remote({ "a.txt": "a\n" });
      const absent = await prepared(h, remote);
      expect(await commit(h, absent.folder)).toEqual({
        kind: "unchanged",
        head: absent.result.baseHead,
        ahead: false,
      });
      const head = await h.commitOnRemote(remote, branch, { "b.txt": "b\n" });
      const existing = await prepared(h, remote);
      expect(await commit(h, existing.folder)).toEqual({
        kind: "unchanged",
        head,
        ahead: true,
      });
      const scratch = await prepared(h, remote, "from-scratch");
      expect(await commit(h, scratch.folder)).toEqual({
        kind: "unchanged",
        head: scratch.result.baseHead,
        ahead: false,
      });
    });

    test.each([
      [".git/HEAD", "ref: refs/heads/main\n"],
      ["deep/inside/.git", "gitdir: /elsewhere\n"],
      ["sub/.GIT/config", "[core]\n"],
    ])(
      "Git metadata at %s is refused, and nothing is committed",
      async (path, text) => {
        const h = await setup();
        const remote = await h.remote({
          ".gitignore": "ignored/\n",
          "a.txt": "a\n",
        });
        const { folder, result } = await prepared(h, remote);
        await h.tree.write(folder, "web", "a.txt", "changed\n");
        await h.tree.write(folder, "web", path, text);
        const done = await commit(h, folder);
        expect(done.kind).toBe("invalid");
        expect(await h.head(remote, "main")).toBe(result.baseHead);
      },
    );

    test("Git metadata inside an ignored folder is accepted and not committed", async () => {
      const h = await setup();
      const remote = await h.remote({
        ".gitignore": "ignored/\n",
        "a.txt": "a\n",
      });
      const { folder } = await prepared(h, remote);
      await h.tree.write(folder, "web", "ignored/dep/.git/HEAD", "x\n");
      await h.tree.write(folder, "web", "a.txt", "changed\n");
      const done = await commit(h, folder);
      expect(done.kind).toBe("committed");
    });

    test("a working tree's root replaced by a link to a folder on the machine is refused, and nothing of it is read", async () => {
      const h = await setup();
      const remote = await h.remote({ "a.txt": "a\n" });
      const { folder } = await prepared(h, remote);
      const outside = await h.hostFolder({ "secret.txt": "host only\n" });
      await h.tree.replaceRoot(folder, "web", outside);
      expect((await commit(h, folder)).kind).toBe("invalid");
    });

    test("a push creates the branch, and only the branch changes on the remote (CI-001)", async () => {
      const h = await setup();
      const remote = await h.remote({ "a.txt": "a\n" });
      const base = await h.head(remote, "main");
      const { folder } = await prepared(h, remote);
      await h.tree.write(folder, "web", "a.txt", "b\n");
      const done = await commit(h, folder);
      if (done.kind !== "committed") throw new Error(done.kind);
      await h.repositories.push({
        folder,
        service: "web",
        repository: remote,
        branch,
        commit: done.head,
        expected: null,
        signal,
      });
      expect(await h.branches(remote)).toEqual(["main", branch]);
      expect(await h.head(remote, "main")).toBe(base);
      expect(await h.head(remote, branch)).toBe(done.head);
    });

    test("a push on a branch that moved after preparation is refused, and the remote keeps the newer head (CI-002)", async () => {
      const h = await setup();
      const remote = await h.remote({ "a.txt": "a\n" });
      const head = await h.commitOnRemote(remote, branch, { "b.txt": "b\n" });
      const { folder } = await prepared(h, remote);
      await h.tree.write(folder, "web", "c.txt", "c\n");
      const done = await commit(h, folder);
      if (done.kind !== "committed") throw new Error(done.kind);
      const newer = await h.commitOnRemote(remote, branch, { "d.txt": "d\n" });
      expect(
        await h.repositories.push({
          folder,
          service: "web",
          repository: remote,
          branch,
          commit: done.head,
          expected: head,
          signal,
        }),
      ).toEqual({ kind: "moved" });
      expect(await h.head(remote, branch)).toBe(newer);
    });

    test("a push of a branch someone created after preparation is refused", async () => {
      const h = await setup();
      const remote = await h.remote({ "a.txt": "a\n" });
      const { folder } = await prepared(h, remote);
      await h.tree.write(folder, "web", "c.txt", "c\n");
      const done = await commit(h, folder);
      if (done.kind !== "committed") throw new Error(done.kind);
      const theirs = await h.commitOnRemote(remote, branch, { "d.txt": "d\n" });
      expect(
        await h.repositories.push({
          folder,
          service: "web",
          repository: remote,
          branch,
          commit: done.head,
          expected: null,
          signal,
        }),
      ).toEqual({ kind: "moved" });
      expect(await h.head(remote, branch)).toBe(theirs);
    });

    test("from scratch replaces the branch's history on the push", async () => {
      const h = await setup();
      const remote = await h.remote({ "a.txt": "a\n" });
      const head = await h.commitOnRemote(remote, branch, { "old.txt": "o\n" });
      const { folder, result } = await prepared(h, remote, "from-scratch");
      await h.tree.write(folder, "web", "new.txt", "n\n");
      const done = await commit(h, folder);
      if (done.kind !== "committed") throw new Error(done.kind);
      expect(
        await h.repositories.push({
          folder,
          service: "web",
          repository: remote,
          branch,
          commit: done.head,
          expected: head,
          signal,
        }),
      ).toEqual({ kind: "pushed" });
      expect(await h.parents(remote, done.head)).toEqual([result.baseHead]);
      expect(Object.keys(await h.filesAt(remote, done.head))).toEqual([
        "a.txt",
        "new.txt",
      ]);
      const reset = await prepared(h, remote, "from-scratch");
      expect(
        await h.repositories.push({
          folder: reset.folder,
          service: "web",
          repository: remote,
          branch,
          commit: reset.result.baseHead,
          expected: done.head,
          signal,
        }),
      ).toEqual({ kind: "pushed" });
      expect(await h.head(remote, branch)).toBe(reset.result.baseHead);
    });

    test("an unreachable remote, a missing base branch and a transport that runs a command fail the preparation", async () => {
      const h = await setup();
      const remote = await h.remote({ "a.txt": "a\n" });
      for (const t of [
        target(h.unreachable),
        target(remote, "web", "no-such-base"),
        target("ext::sh -c true", "web"),
      ]) {
        const result = await h.repositories.prepare({
          folder: await h.folder(),
          target: t,
          branch,
          prepare: "continue",
          signal,
        });
        expect(result.kind).toBe("failed");
      }
    });

    test("two runs prepare the same repository at once, and a later preparation sees what moved", async () => {
      const h = await setup();
      const remote = await h.remote({ "a.txt": "a\n" });
      const [one, two] = await Promise.all([
        prepared(h, remote),
        prepared(h, remote),
      ]);
      expect(one.result.baseHead).toBe(two.result.baseHead);
      expect(await h.tree.read(two.folder, "web", "a.txt")).toBe("a\n");
      const moved = await h.commitOnRemote(remote, "main", { "a.txt": "b\n" });
      const three = await prepared(h, remote);
      expect(three.result.baseHead).toBe(moved);
      expect(await h.tree.read(three.folder, "web", "a.txt")).toBe("b\n");
    });
  });
}
