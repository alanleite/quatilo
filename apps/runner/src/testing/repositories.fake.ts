// Repositories in memory (specs/015-runner-repositories): remotes with
// branches and commits, and the working trees of run folders. It follows the
// contract suite, with Git's behavior reduced to what the suite checks: a
// conflict is a file both sides changed, and ignore rules are `name/`,
// `*.ext` and plain names in the root's `.gitignore`.
import type {
  CommitResult,
  PrepareResult,
  PushResult,
} from "../domain/code.ts";
import type { Repositories } from "../ports.ts";
import type {
  RemoteEntry,
  RepositoriesHarness,
} from "./repositories.contract.ts";

type Entry = RemoteEntry;
type Commit = Readonly<{
  id: string;
  parents: readonly string[];
  files: ReadonlyMap<string, Entry>;
}>;
type Remote = { branches: Map<string, string> };
type Tree = {
  entries: Map<string, Entry>;
  checkedOut: string;
  baseHead: string;
  mergeHead: string | null;
  replacedBy: string | null;
};

type Operation = "prepare" | "commit" | "sign" | "push";

export type FakeRepositories = RepositoriesHarness &
  Readonly<{
    /** Makes the next call of an operation fail. */
    failNext: (operation: Operation, reason?: string) => void;
    /** The next push reaches the remote, but its answer is lost: it reports a failure. */
    loseNextPushAnswer: () => void;
    /** Runs `edit` the moment the next push starts, such as to move the branch. */
    beforeNextPush: (edit: () => Promise<void>) => void;
    /** Every push the fake took, in order. */
    pushes: () => readonly Readonly<{
      repository: string;
      branch: string;
      commit: string;
      expected: string | null;
    }>[];
    /** Every preparation's folder and service, in order. */
    prepared: () => readonly Readonly<{ folder: string; service: string }>[];
  }>;

const textOf = (entry: Entry | undefined): string | null =>
  entry === undefined ? null : typeof entry === "string" ? entry : null;

const same = (a: Entry | undefined, b: Entry | undefined): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const isGitSegment = (path: string): boolean =>
  path.split("/").some((s) => s.toLowerCase() === ".git");

/** Whether the root `.gitignore`'s rules exclude a path. */
function ignored(rules: string, path: string): boolean {
  const segments = path.split("/");
  const base = segments[segments.length - 1] ?? "";
  return rules
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"))
    .some((rule) => {
      if (rule.endsWith("/"))
        return segments.slice(0, -1).includes(rule.slice(0, -1));
      if (rule.startsWith("*.")) return base.endsWith(rule.slice(1));
      return base === rule || path === rule;
    });
}

export function createFakeRepositories(): FakeRepositories {
  const commits = new Map<string, Commit>();
  const remotes = new Map<string, Remote>();
  const trees = new Map<string, Tree>();
  const failing = new Map<Operation, string>();
  const pushLog: {
    repository: string;
    branch: string;
    commit: string;
    expected: string | null;
  }[] = [];
  const preparedLog: { folder: string; service: string }[] = [];
  let loseAnswer = false;
  let beforePush: (() => Promise<void>) | null = null;
  let counter = 0;
  const unreachable = "fake://unreachable";

  const newCommit = (
    parents: readonly string[],
    files: ReadonlyMap<string, Entry>,
  ): string => {
    counter += 1;
    const id = counter.toString(16).padStart(40, "0");
    commits.set(id, { id, parents, files: new Map(files) });
    return id;
  };

  const ancestors = (id: string): readonly string[] => {
    const seen: string[] = [];
    const queue = [id];
    while (queue.length > 0) {
      const next = queue.shift() as string;
      if (seen.includes(next)) continue;
      seen.push(next);
      queue.push(...(commits.get(next)?.parents ?? []));
    }
    return seen;
  };

  const filesOf = (id: string): ReadonlyMap<string, Entry> =>
    commits.get(id)?.files ?? new Map();

  const key = (folder: string, service: string) => `${folder}#${service}`;

  const take = (operation: Operation): string | null => {
    const reason = failing.get(operation);
    if (reason === undefined) return null;
    failing.delete(operation);
    return reason;
  };

  const repositories: Repositories = {
    prepare: async ({ folder, target, branch, prepare }) => {
      const failed = take("prepare");
      if (failed !== null) return { kind: "failed", reason: failed };
      const remote = remotes.get(target.repository);
      if (remote === undefined)
        return {
          kind: "failed",
          reason: `cannot reach ${target.repository}`,
        };
      const baseHead = remote.branches.get(target.base);
      if (baseHead === undefined)
        return {
          kind: "failed",
          reason: `the base branch ${target.base} does not exist`,
        };
      const branchHead = remote.branches.get(branch) ?? null;
      const checkedOut =
        prepare === "from-scratch" || branchHead === null
          ? baseHead
          : branchHead;
      const entries = new Map(filesOf(checkedOut));
      const merging =
        prepare === "update" &&
        branchHead !== null &&
        !ancestors(branchHead).includes(baseHead);
      const conflicts: string[] = [];
      if (merging) {
        const ours = ancestors(branchHead);
        const mergeBase =
          ancestors(baseHead).find((id) => ours.includes(id)) ?? baseHead;
        const old = filesOf(mergeBase);
        const theirs = filesOf(baseHead);
        const paths = [...new Set([...entries.keys(), ...theirs.keys()])];
        for (const path of paths.toSorted()) {
          const o = entries.get(path);
          const t = theirs.get(path);
          const b = old.get(path);
          if (same(o, t) || same(t, b)) continue;
          if (same(o, b)) {
            if (t === undefined) entries.delete(path);
            else entries.set(path, t);
            continue;
          }
          conflicts.push(path);
          entries.set(
            path,
            `<<<<<<< ours\n${textOf(o) ?? ""}=======\n${textOf(t) ?? ""}>>>>>>> theirs\n`,
          );
        }
      }
      trees.set(key(folder, target.service), {
        entries,
        checkedOut,
        baseHead,
        mergeHead: merging ? baseHead : null,
        replacedBy: null,
      });
      preparedLog.push({ folder, service: target.service });
      return {
        kind: "prepared",
        ...target,
        branchHead,
        baseHead,
        conflicts,
      } satisfies PrepareResult;
    },

    commit: async ({
      folder,
      service,
      sign,
      signal,
    }): Promise<CommitResult> => {
      const failed = take("commit");
      if (failed !== null) return { kind: "failed", reason: failed };
      const tree = trees.get(key(folder, service));
      if (tree === undefined) return { kind: "failed", reason: "not prepared" };
      if (tree.replacedBy !== null)
        return {
          kind: "invalid",
          problems: [`the working tree of ${service} is not a directory`],
        };
      const rules = textOf(tree.entries.get(".gitignore")) ?? "";
      const metadata = [...tree.entries.keys()].filter(
        (p) => isGitSegment(p) && !ignored(rules, p),
      );
      if (metadata.length > 0)
        return {
          kind: "invalid",
          problems: metadata.map((p) => `Git metadata at ${p}`),
        };
      const staged = new Map(
        [...tree.entries].filter(
          ([p]) => !isGitSegment(p) && !ignored(rules, p),
        ),
      );
      const before = filesOf(tree.checkedOut);
      const changed =
        staged.size !== before.size ||
        [...staged].some(([p, e]) => !same(e, before.get(p)));
      const createsCommit = changed || tree.mergeHead !== null;
      const parents = [
        tree.checkedOut,
        ...(tree.mergeHead === null ? [] : [tree.mergeHead]),
      ];
      if (sign) {
        const expected = sign.expected;
        if (signal.aborted) return { kind: "failed", reason: "cancelled" };
        if (
          expected !== null &&
          !parents.some((parent) => ancestors(parent).includes(expected))
        )
          return { kind: "failed", reason: "not a fast-forward" };
        if (!createsCommit && expected !== null && expected !== tree.checkedOut)
          return { kind: "failed", reason: "no new commit to sign" };
        const refused = createsCommit ? take("sign") : null;
        if (refused !== null) return { kind: "failed", reason: refused };
      }
      const head = createsCommit ? newCommit(parents, staged) : tree.checkedOut;
      const base = ancestors(tree.baseHead);
      return {
        kind: createsCommit ? "committed" : "unchanged",
        head,
        ahead: ancestors(head).some((id) => !base.includes(id)),
      };
    },

    push: async ({
      repository,
      branch,
      commit,
      expected,
      signed,
    }): Promise<PushResult> => {
      const edit = beforePush;
      beforePush = null;
      if (edit !== null) await edit();
      const failed = take("push");
      if (failed !== null) return { kind: "failed", reason: failed };
      const remote = remotes.get(repository);
      if (remote === undefined)
        return { kind: "failed", reason: `cannot reach ${repository}` };
      pushLog.push({ repository, branch, commit, expected });
      if ((remote.branches.get(branch) ?? null) !== expected)
        return { kind: "moved" };
      remote.branches.set(branch, commit);
      if (loseAnswer) {
        loseAnswer = false;
        if (!signed) return { kind: "failed", reason: "the answer was lost" };
      }
      return { kind: "pushed" };
    },
  };

  const treeOf = (folder: string, service: string): Tree => {
    const tree = trees.get(key(folder, service));
    if (tree === undefined)
      throw new Error(`no working tree ${service} in ${folder}`);
    return tree;
  };

  let folders = 0;
  return {
    repositories,
    remote: async (files, base = "main") => {
      const address = `fake://remote-${remotes.size + 1}`;
      const root = newCommit([], new Map(Object.entries(files)));
      remotes.set(address, { branches: new Map([[base, root]]) });
      return address;
    },
    commitOnRemote: async (address, branch, files, from) => {
      const remote = remotes.get(address);
      if (remote === undefined) throw new Error(`no remote ${address}`);
      const parent =
        remote.branches.get(branch) ?? remote.branches.get(from ?? "main");
      if (parent === undefined) throw new Error("no parent");
      const next = new Map(filesOf(parent));
      for (const [path, text] of Object.entries(files))
        if (text === null) next.delete(path);
        else next.set(path, text);
      const id = newCommit([parent], next);
      remote.branches.set(branch, id);
      return id;
    },
    head: async (address, branch) =>
      remotes.get(address)?.branches.get(branch) ?? null,
    branches: async (address) =>
      [...(remotes.get(address)?.branches.keys() ?? [])].toSorted(),
    filesAt: async (_address, id) =>
      Object.fromEntries(
        [...filesOf(id)].toSorted(([a], [b]) => (a < b ? -1 : 1)),
      ),
    parents: async (_address, id) => commits.get(id)?.parents ?? [],
    folder: async () => {
      folders += 1;
      return `/runs/run-${folders}`;
    },
    hostFolder: async () => "/host/outside",
    tree: {
      write: async (folder, service, path, text) => {
        const tree = treeOf(folder, service);
        if (text === null) tree.entries.delete(path);
        else tree.entries.set(path, text);
      },
      read: async (folder, service, path) =>
        textOf(treeOf(folder, service).entries.get(path)),
      list: async (folder, service) =>
        [...treeOf(folder, service).entries]
          .map(([p, e]) => (typeof e === "string" ? p : `${p} -> ${e.link}`))
          .toSorted(),
      link: async (folder, service, path, target) => {
        treeOf(folder, service).entries.set(path, { link: target });
      },
      folder: async () => {},
      replaceRoot: async (folder, service, target) => {
        treeOf(folder, service).replacedBy = target;
      },
    },
    runFolderText: async () => "",
    unreachable,
    failNext: (operation, reason = `${operation} failing`) => {
      failing.set(operation, reason);
    },
    loseNextPushAnswer: () => {
      loseAnswer = true;
    },
    beforeNextPush: (edit) => {
      beforePush = edit;
    },
    pushes: () => pushLog.slice(),
    prepared: () => preparedLog.slice(),
  };
}
