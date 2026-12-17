// The contract every CodeHost passes: the fake, and the GitHub adapter
// against the local stand-in of GitHub's API, which serves the fake's state
// (specs/016-orchestrator/contracts/code-host.md). No answer holds the token.
import { describe, expect, test } from "bun:test";
import type { CodeHost } from "../ports.ts";
import type { CodeHostControl } from "./code-host.fake.ts";
import { apiRepository, webRepository } from "./fixtures.ts";

export type CodeHostHarness = Readonly<{
  host: CodeHost;
  control: CodeHostControl;
  /** The token the host was given, which no answer may hold. */
  token: string;
}>;

const branch = "quatilo/art-host";

export function codeHostContract(
  name: string,
  setup: () => Promise<CodeHostHarness>,
) {
  describe(`CodeHost contract: ${name}`, () => {
    const answers: unknown[] = [];
    const kept = <T>(value: T): T => {
      answers.push(value);
      return value;
    };

    test("the open pull request from the branch to the base is found and read", async () => {
      const h = await setup();
      const number = h.control.open(apiRepository, {
        branch,
        base: "main",
        head: "a1",
      });
      const found = kept(await h.host.findOpen(apiRepository, branch, "main"));
      expect(found).toMatchObject({
        number,
        head: "a1",
        state: "open",
        mergeable: true,
        behind: false,
        blocked: false,
        mergeCommit: null,
        checks: [],
      });
      expect(
        kept(await h.host.findOpen(apiRepository, "quatilo/other", "main")),
      ).toBeNull();
      expect(
        kept(await h.host.findOpen(webRepository, branch, "main")),
      ).toBeNull();
    });

    test("explicit merge methods are preserved and preflight refusal writes nothing", async () => {
      const h = await setup();
      for (const method of ["merge", "squash", "rebase"] as const) {
        const number = h.control.open(apiRepository, {
          branch,
          base: "main",
          head: "head",
        });
        const policy = { base: "main", method };
        const before = h.control.merges().length;
        h.control.allowMergeMethods(apiRepository, []);
        expect(
          await h.host.merge(apiRepository, number, "head", policy),
        ).toMatchObject({
          refused: expect.stringContaining(`disallow ${method}`),
        });
        h.control.allowMergeMethods(apiRepository, [method]);
        expect(
          await h.host.merge(apiRepository, number, "stale", policy),
        ).toMatchObject({ refused: expect.stringContaining("head changed") });
        h.control.patch(apiRepository, number, { base: "retargeted" });
        expect(
          await h.host.merge(apiRepository, number, "head", policy),
        ).toMatchObject({ refused: expect.stringContaining("target branch") });
        expect(h.control.merges()).toHaveLength(before);
        h.control.patch(apiRepository, number, { base: "main" });
        expect(
          await h.host.merge(apiRepository, number, "head", policy),
        ).toMatchObject({ merged: expect.any(String) });
        expect(h.control.merges().at(-1)).toMatchObject({ number, method });
      }
    });

    test("a squash merge's commit title is the pull request's title and number; other methods send none", async () => {
      const h = await setup();
      const squashed = h.control.open(apiRepository, {
        branch,
        base: "main",
        head: "squash-head",
        title: "fix: Payment fails on Safari",
      });
      expect(
        kept(
          await h.host.merge(apiRepository, squashed, "squash-head", {
            base: "main",
            method: "squash",
          }),
        ),
      ).toMatchObject({ merged: expect.any(String) });
      expect(h.control.merges().at(-1)).toMatchObject({
        number: squashed,
        method: "squash",
        commitTitle: `fix: Payment fails on Safari (#${squashed})`,
      });
      const merged = h.control.open(apiRepository, {
        branch: "quatilo/art-host-merge",
        base: "main",
        head: "merge-head",
        title: "feat: Something",
      });
      await h.host.merge(apiRepository, merged, "merge-head", {
        base: "main",
        method: "merge",
      });
      expect(h.control.merges().at(-1)?.commitTitle).toBeUndefined();
    });

    test("closing comments and closes; deleting the branch twice succeeds; a merged pull request is not closed", async () => {
      const h = await setup();
      const number = h.control.open(apiRepository, {
        branch,
        base: "main",
        head: "c1",
      });
      expect(
        kept(
          await h.host.closePullRequest(
            apiRepository,
            number,
            "Closed by Quatilo.",
          ),
        ),
      ).toEqual({ closed: true, commentProblem: null });
      expect(h.control.pull(apiRepository, number)).toMatchObject({
        state: "closed",
        comments: ["Closed by Quatilo."],
      });
      expect(await h.host.findOpen(apiRepository, branch, "main")).toBeNull();
      expect(h.control.hasBranch(apiRepository, branch)).toBe(true);
      expect(kept(await h.host.deleteBranch(apiRepository, branch))).toBe(
        "deleted",
      );
      expect(h.control.hasBranch(apiRepository, branch)).toBe(false);
      expect(kept(await h.host.deleteBranch(apiRepository, branch))).toBe(
        "deleted",
      );
      const merged = h.control.open(apiRepository, {
        branch: "quatilo/art-host-merged",
        base: "main",
        head: "m1",
      });
      await h.host.merge(apiRepository, merged, "m1");
      expect(
        kept(await h.host.closePullRequest(apiRepository, merged, "no")),
      ).toEqual({ refused: expect.any(String) });
      expect(h.control.pull(apiRepository, merged)?.state).toBe("merged");
      h.control.setDown(true);
      expect(
        kept(await h.host.closePullRequest(apiRepository, number, "again")),
      ).toEqual({ unreachable: expect.any(String) });
      expect(kept(await h.host.deleteBranch(apiRepository, branch))).toEqual({
        unreachable: expect.any(String),
      });
      h.control.setDown(false);
    });

    test("reading a pull request's state says open, merged or closed, with who and when when the host says", async () => {
      const h = await setup();
      const open = h.control.open(apiRepository, {
        branch: "quatilo/art-state-open",
        base: "main",
        head: "o1",
      });
      expect(await h.host.readState(apiRepository, open)).toEqual({
        state: "open",
      });
      const merged = h.control.open(apiRepository, {
        branch: "quatilo/art-state-merged",
        base: "main",
        head: "m1",
      });
      h.control.mergeOutside(apiRepository, merged, {
        by: "rosa",
        at: "2026-12-17T10:00:00Z",
        commit: "c0ffee",
      });
      expect(await h.host.readState(apiRepository, merged)).toEqual({
        state: "merged",
        commit: "c0ffee",
        by: "rosa",
        at: "2026-12-17T10:00:00Z",
      });
      const closed = h.control.open(apiRepository, {
        branch: "quatilo/art-state-closed",
        base: "main",
        head: "x1",
      });
      h.control.closeOutside(apiRepository, closed, {
        by: "tomas",
        at: "2026-12-17T11:00:00Z",
      });
      expect(await h.host.readState(apiRepository, closed)).toEqual({
        state: "closed",
        by: "tomas",
        at: "2026-12-17T11:00:00Z",
      });
      const silent = h.control.open(apiRepository, {
        branch: "quatilo/art-state-silent",
        base: "main",
        head: "s1",
      });
      h.control.closeOutside(apiRepository, silent, { by: null, at: null });
      expect(await h.host.readState(apiRepository, silent)).toMatchObject({
        state: "closed",
        by: null,
      });
      h.control.setDown(true);
      expect(await h.host.readState(apiRepository, open)).toEqual({
        unreachable: expect.any(String),
      });
      h.control.setDown(false);
    });

    test("discovery finds open and previously merged pulls, but not closed pulls", async () => {
      const h = await setup();
      expect(await h.host.discover(apiRepository, branch, "main")).toBeNull();
      const closed = h.control.open(apiRepository, {
        branch,
        base: "main",
        head: "closed",
      });
      h.control.patch(apiRepository, closed, { state: "closed" });
      expect(await h.host.discover(apiRepository, branch, "main")).toBeNull();
      const number = h.control.open(apiRepository, {
        branch,
        base: "main",
        head: "merged-head",
      });
      expect(
        await h.host.discover(apiRepository, branch, "main"),
      ).toMatchObject({
        number,
        state: "open",
      });
      expect(await h.host.merge(apiRepository, number, "merged-head")).toEqual({
        merged: expect.any(String),
      });
      expect(
        await h.host.discover(apiRepository, branch, "main"),
      ).toMatchObject({
        number,
        state: "merged",
        mergeCommit: expect.any(String),
      });
      expect(await h.host.findOpen(apiRepository, branch, "main")).toBeNull();
      expect(await h.host.discover(apiRepository, branch, "other")).toBeNull();
      expect(await h.host.discover(webRepository, branch, "main")).toBeNull();
    });

    test("discovery refuses ambiguous open or merged pulls without changing findOpen", async () => {
      const h = await setup();
      const first = h.control.open(apiRepository, {
        branch,
        base: "main",
        head: "first",
      });
      await h.host.merge(apiRepository, first, "first");
      const second = h.control.open(apiRepository, {
        branch,
        base: "main",
        head: "second",
      });
      expect(await h.host.discover(apiRepository, branch, "main")).toEqual({
        unreachable: expect.any(String),
      });
      expect(
        await h.host.findOpen(apiRepository, branch, "main"),
      ).toMatchObject({
        number: second,
      });
      h.control.patch(apiRepository, first, {
        state: "closed",
        mergeCommit: null,
      });
      h.control.patch(apiRepository, second, {
        state: "merged",
        mergeCommit: null,
      });
      expect(await h.host.discover(apiRepository, branch, "main")).toEqual({
        unreachable: expect.any(String),
      });
      h.control.setDown(true);
      expect(await h.host.discover(apiRepository, branch, "main")).toEqual({
        unreachable: expect.any(String),
      });
    });

    test("discovery refuses a full page even when all pulls are closed", async () => {
      const h = await setup();
      for (let i = 0; i < 100; i++) {
        const number = h.control.open(apiRepository, {
          branch,
          base: "main",
          head: `head-${i}`,
        });
        h.control.patch(apiRepository, number, { state: "closed" });
      }
      expect(await h.host.discover(apiRepository, branch, "main")).toEqual({
        unreachable: expect.any(String),
      });
    });

    test("checks, behind, a conflict and blocked are read as they are", async () => {
      const h = await setup();
      const number = h.control.open(apiRepository, {
        branch,
        base: "main",
        head: "a2",
      });
      h.control.patch(apiRepository, number, {
        behind: true,
        checks: [
          { name: "ci", state: "passed" },
          { name: "lint", state: "failed" },
          { name: "e2e", state: "pending" },
        ],
      });
      const read = kept(await h.host.read(apiRepository, number));
      expect(read).toMatchObject({ behind: true, blocked: false });
      expect(
        "checks" in read
          ? read.checks.map((c) => `${c.name}:${c.state}`).toSorted()
          : [],
      ).toEqual(["ci:passed", "e2e:pending", "lint:failed"]);
      h.control.patch(apiRepository, number, {
        mergeable: false,
        behind: false,
        blocked: false,
      });
      expect(kept(await h.host.read(apiRepository, number))).toMatchObject({
        mergeable: false,
      });
      h.control.patch(apiRepository, number, { mergeable: null });
      expect(kept(await h.host.read(apiRepository, number))).toMatchObject({
        mergeable: null,
      });
    });

    test("review decisions are read for the pull request's current head", async () => {
      const h = await setup();
      const number = h.control.open(apiRepository, {
        branch,
        base: "main",
        head: "review-head",
      });
      for (const review of [
        "required",
        "changes-requested",
        "approved",
        null,
      ] as const) {
        h.control.patch(apiRepository, number, { review });
        expect(await h.host.read(apiRepository, number)).toMatchObject({
          review,
        });
      }
    });

    test("a merge at the observed head merges and gives its commit; a moved head is unknown, to be read again", async () => {
      const h = await setup();
      const number = h.control.open(apiRepository, {
        branch,
        base: "main",
        head: "a3",
      });
      expect(
        kept(await h.host.merge(apiRepository, number, "old")),
      ).toMatchObject({
        unknown: expect.any(String),
      });
      const merged = kept(await h.host.merge(apiRepository, number, "a3"));
      expect(merged).toEqual({ merged: expect.any(String) });
      const read = kept(await h.host.read(apiRepository, number));
      expect(read).toMatchObject({
        state: "merged",
        mergeCommit: "merged" in merged ? merged.merged : "",
      });
      expect(
        kept(await h.host.findOpen(apiRepository, branch, "main")),
      ).toBeNull();
      expect(h.control.merges()).toHaveLength(1);
    });

    test("a merge whose answer is lost is unknown, and reading shows it merged", async () => {
      const h = await setup();
      const number = h.control.open(apiRepository, {
        branch,
        base: "main",
        head: "a4",
      });
      h.control.loseNextMerge();
      expect(kept(await h.host.merge(apiRepository, number, "a4"))).toEqual({
        unknown: expect.any(String),
      });
      expect(kept(await h.host.read(apiRepository, number))).toMatchObject({
        state: "merged",
      });
    });

    test("a pull request that is not mergeable is refused", async () => {
      const h = await setup();
      const number = h.control.open(apiRepository, {
        branch,
        base: "main",
        head: "a5",
      });
      h.control.patch(apiRepository, number, { mergeable: false });
      expect(kept(await h.host.merge(apiRepository, number, "a5"))).toEqual({
        refused: expect.any(String),
      });
    });

    test("a branch only behind is updated at its head; a moved head is refused", async () => {
      const h = await setup();
      const number = h.control.open(apiRepository, {
        branch,
        base: "main",
        head: "a6",
      });
      h.control.patch(apiRepository, number, { behind: true });
      expect(
        kept(await h.host.updateBranch(apiRepository, number, "old")),
      ).toEqual({
        refused: expect.any(String),
      });
      expect(kept(await h.host.updateBranch(apiRepository, number, "a6"))).toBe(
        "updated",
      );
      expect(kept(await h.host.read(apiRepository, number))).toMatchObject({
        behind: false,
      });
    });

    test("a code host that does not answer is unreachable, and a merge unknown", async () => {
      const h = await setup();
      const number = h.control.open(apiRepository, {
        branch,
        base: "main",
        head: "a7",
      });
      h.control.setDown(true);
      expect(
        kept(await h.host.findOpen(apiRepository, branch, "main")),
      ).toEqual({
        unreachable: expect.any(String),
      });
      expect(kept(await h.host.read(apiRepository, number))).toEqual({
        unreachable: expect.any(String),
      });
      expect(kept(await h.host.merge(apiRepository, number, "a7"))).toEqual({
        unknown: expect.any(String),
      });
      h.control.setDown(false);
    });

    test("problems: a missing token, an off-host repository and one with no owner and name", async () => {
      const h = await setup();
      expect(
        await h.host.problems([
          apiRepository,
          "shop",
          "https://gitlab.com/example/api.git",
        ]),
      ).toEqual([
        "the repository shop is not on GitHub or names no owner and repository",
        "the repository https://gitlab.com/example/api.git is not on GitHub or names no owner and repository",
      ]);
      h.control.setToken(null);
      expect(await h.host.problems([apiRepository])).toEqual([
        "the workspace's .env has no QUATILO_GITHUB_TOKEN",
      ]);
    });

    test("no answer holds the token (CI-005)", async () => {
      const h = await setup();
      expect(JSON.stringify(answers)).not.toContain(h.token);
    });
  });
}
