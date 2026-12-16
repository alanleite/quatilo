// The code host in memory (specs/015-runner-repositories): open pull requests
// per repository, numbered in order, with their title and body; asked to, it
// sets them again on one it finds (specs/110-reopen-step).
import type { PullRequestResult } from "../domain/code.ts";
import type { CodeHost } from "../ports.ts";
import type { CodeHostHarness } from "./code-host.contract.ts";

type Pull = {
  number: number;
  head: string;
  base: string;
  title: string;
  body: string;
};

export type FakeCodeHost = CodeHostHarness &
  Readonly<{
    /** Makes the next call fail. */
    failNext: (reason?: string) => void;
    /** Every call, in order. */
    calls: () => readonly Readonly<{
      repository: string;
      branch: string;
      base: string;
      title: string;
      body: string;
      update: boolean;
    }>[];
  }>;

export function createFakeCodeHost(): FakeCodeHost {
  const pulls = new Map<string, Pull[]>();
  const log: {
    repository: string;
    branch: string;
    base: string;
    title: string;
    body: string;
    update: boolean;
  }[] = [];
  let failing: string | null = null;
  let refusing = false;
  let next = 0;

  const host: CodeHost = {
    ensurePullRequest: async ({
      repository,
      branch,
      base,
      title,
      body,
      update,
    }): Promise<PullRequestResult> => {
      log.push({
        repository,
        branch,
        base,
        title,
        body,
        update: update === true,
      });
      if (failing !== null) {
        const reason = failing;
        failing = null;
        return { kind: "failed", reason };
      }
      const list = pulls.get(repository) ?? [];
      const found = list.find((p) => p.head === branch && p.base === base);
      const url = (n: number) => `${repository}/pull/${n}`;
      if (found !== undefined) {
        if (update === true && !refusing)
          pulls.set(
            repository,
            list.map((p) => (p === found ? { ...p, title, body } : p)),
          );
        return { kind: "found", number: found.number, url: url(found.number) };
      }
      next += 1;
      pulls.set(repository, [
        ...list,
        { number: next, head: branch, base, title, body },
      ]);
      return { kind: "opened", number: next, url: url(next) };
    },
  };

  return {
    host,
    repository: (owner, name) => `fake://${owner}/${name}.git`,
    failing: () => ({
      ensurePullRequest: async () => ({
        kind: "failed",
        reason: "the host answered 500",
      }),
    }),
    pulls: async (repository) =>
      (pulls.get(repository) ?? []).map(({ number, head, base }) => ({
        number,
        head,
        base,
      })),
    text: async (repository, number) => {
      const pull = (pulls.get(repository) ?? []).find(
        (p) => p.number === number,
      );
      return pull === undefined ? null : { title: pull.title, body: pull.body };
    },
    refuseUpdates: () => {
      refusing = true;
    },
    failNext: (reason = "the host failed") => {
      failing = reason;
    },
    calls: () => log.slice(),
  };
}
