// FR-013 to FR-018, CI-003, CI-004: the merge step's decisions on what the
// code host shows.
import { describe, expect, test } from "bun:test";
import { validateEventForWrite } from "@quatilo/contracts";
import {
  andThen,
  type Decided,
  dispatch,
  sessionEnded,
} from "../../src/domain/decisions.ts";
import {
  decideMerge,
  type MergeDecided,
  type MergeObservation,
  mergeAnswered,
  type PullRequest,
  type Seen,
  updateAnswered,
} from "../../src/domain/merge.ts";
import type { ExecutionRun } from "../../src/domain/run.ts";
import {
  apiRepository,
  context,
  hashOf,
  isoAt,
  started,
  webRepository,
} from "../../src/testing/fixtures.ts";

const versions = [
  {
    name: "change-plan",
    flow: "change",
    step: "plan",
    flowRun: "fr-change",
    version: 1,
    files: [{ path: "fields.json", hash: hashOf(1) }],
  },
];
const approved = { versions };
let n = 0;
const ctx = (second = 1) => {
  n += 1;
  return context(isoAt(second), 5000 + n * 20);
};
const fresh = (run: ExecutionRun): Decided => ({ run, facts: [], work: [] });

/** A run whose implement and validate ended done, now in its merge step. */
function inMerge(): ExecutionRun {
  let d = andThen(started(), (r) =>
    dispatch(
      r,
      {
        approval: approved,
        setup: [],
        models: {
          model: "openrouter/vendor/model-a",
          fallback: { model: "openrouter/vendor/fallback" },
        },
      },
      ctx(),
      null,
    ),
  );
  for (let i = 0; i < 2; i += 1)
    d = andThen(fresh(d.run), (r) => {
      const ended = sessionEnded(
        r,
        {
          workItem: r.waiting as string,
          outcome: { outcome: "done" },
          fact: "f",
        },
        ctx(),
      );
      return andThen(ended, (s) =>
        dispatch(
          s,
          {
            approval: approved,
            setup: [],
            models: {
              model: "openrouter/vendor/model-a",
              fallback: { model: "openrouter/vendor/fallback" },
            },
          },
          ctx(),
          null,
        ),
      );
    });
  expect(d.run.merge).not.toBeNull();
  return d.run;
}

const pr = (
  number: number,
  change: Partial<PullRequest> = {},
): PullRequest => ({
  number,
  url: `https://github.com/example/x/pull/${number}`,
  head: `head-${number}`,
  state: "open",
  mergeCommit: null,
  mergeable: true,
  behind: false,
  blocked: false,
  checks: [{ name: "ci", state: "passed" }],
  review: null,
  ...change,
});

const observe = (
  api: Seen,
  web: Seen,
  approval: MergeObservation["approval"] = approved,
) => ({
  entries: [
    { service: "api", repository: apiRepository, seen: api },
    { service: "web", repository: webRepository, seen: web },
  ],
  approval,
});

const types = (d: Decided) => d.facts.map((f) => f.type);
function valid(d: MergeDecided): MergeDecided {
  for (const e of d.facts) expect(validateEventForWrite(e).ok).toBe(true);
  return d;
}

describe("ready together, in dependency order (FR-013, CI-004)", () => {
  test("required review pauses the budget for days, then permits merging", () => {
    const waiting = pr(1, { blocked: true, review: "required" });
    const first = decideMerge(inMerge(), observe(waiting, pr(2)), ctx(10));
    expect(first.action.kind).toBe("none");
    const later = decideMerge(first.run, observe(waiting, pr(2)), ctx(90_000));
    expect(later.run.state).toBe("going");
    expect(later.action.kind).toBe("none");
    const approvedReview = decideMerge(
      later.run,
      observe(pr(1, { review: "approved" }), pr(2)),
      ctx(90_001),
    );
    expect(approvedReview.action.kind).toBe("merge");
  });

  test("requested changes also hold the merge despite a clean aggregate", () => {
    const d = decideMerge(
      inMerge(),
      observe(pr(1, { review: "changes-requested" }), pr(2)),
      ctx(10),
    );
    expect(d.action.kind).toBe("none");
  });

  test("unknown observation keeps a review pause and other blockers resume the remaining budget", () => {
    const waiting = pr(1, { blocked: true, review: "required" });
    const initial = decideMerge(inMerge(), observe(waiting, pr(2)), ctx(10));
    const unknown = decideMerge(
      initial.run,
      observe({ unreachable: "network" }, pr(2)),
      ctx(70_000),
    );
    expect(unknown.run.state).toBe("going");
    const notFound = decideMerge(
      unknown.run,
      observe(null, pr(2)),
      ctx(70_001),
    );
    expect(notFound.run.state).toBe("going");
    expect(notFound.run.merge?.reviewPausedAt).toBe(
      initial.run.merge?.reviewPausedAt,
    );
    const resumed = decideMerge(
      notFound.run,
      observe(pr(1, { blocked: true, review: "approved" }), pr(2)),
      ctx(70_002),
    );
    expect(resumed.run.state).toBe("going");
    const timedOut = decideMerge(
      resumed.run,
      observe(pr(1, { blocked: true, review: "approved" }), pr(2)),
      ctx(73_700),
    );
    expect(timedOut.run.ended?.kind).toBe("merge-timeout");
  });

  test("overlapping reviews pause once until every unmerged PR is approved", () => {
    const first = decideMerge(
      inMerge(),
      observe(pr(1, { blocked: true, review: "required" }), pr(2)),
      ctx(10),
    );
    const second = decideMerge(
      first.run,
      observe(
        pr(1, { review: "approved" }),
        pr(2, { blocked: true, review: "required" }),
      ),
      ctx(40_000),
    );
    const last = decideMerge(
      second.run,
      observe(pr(1, { review: "approved" }), pr(2, { review: "approved" })),
      ctx(90_000),
    );
    expect(second.run.merge?.reviewPausedAt).toBe(
      first.run.merge?.reviewPausedAt,
    );
    expect(last.action.kind).toBe("merge");
  });

  test("a known conflict is handled even while review is required", () => {
    const decision = decideMerge(
      inMerge(),
      observe(pr(1, { mergeable: false, review: "required" }), pr(2)),
      ctx(10),
    );
    expect(JSON.stringify(decision.facts)).toContain("conflict");
    expect(decision.action.kind).toBe("none");
  });

  test("a failed check or a closed PR is handled during review", () => {
    const failed = decideMerge(
      inMerge(),
      observe(
        pr(1, {
          review: "required",
          checks: [{ name: "ci", state: "failed" }],
        }),
        pr(2),
      ),
      ctx(10),
    );
    expect(JSON.stringify(failed.facts)).toContain("the check ci failed");
    expect(failed.action.kind).toBe("none");
    const waiting = decideMerge(
      inMerge(),
      observe(pr(1, { review: "required", blocked: true }), pr(2)),
      ctx(10),
    );
    const closed = decideMerge(
      waiting.run,
      observe(pr(1, { state: "closed" }), pr(2)),
      ctx(11),
    );
    expect(closed.run.ended?.kind).toBe("failed");
    expect(closed.action.kind).toBe("none");
  });

  test("a dismissed approval or a new head pauses again", () => {
    for (const head of ["head-1", "new-head"]) {
      const first = decideMerge(
        inMerge(),
        observe(pr(1, { review: "required", blocked: true }), pr(2)),
        ctx(10),
      );
      const approvedAgain = decideMerge(
        first.run,
        observe(pr(1, { review: "approved", blocked: true }), pr(2)),
        ctx(20),
      );
      const invalidated = decideMerge(
        approvedAgain.run,
        observe(pr(1, { head, review: "required", blocked: true }), pr(2)),
        ctx(30),
      );
      expect(invalidated.action.kind).toBe("none");
      expect(invalidated.run.merge?.reviewPausedAt).not.toBeNull();
      expect(invalidated.facts).toContainEqual(
        expect.objectContaining({
          type: "execution-review.wait-changed",
          payload: expect.objectContaining({ waiting: true }),
        }),
      );
    }
  });

  test("both ready: api merges first, then web, then the run finishes", () => {
    const first = valid(decideMerge(inMerge(), observe(pr(1), pr(2)), ctx()));
    expect(first.action).toEqual({
      kind: "merge",
      service: "api",
      repository: apiRepository,
      number: 1,
      head: "head-1",
    });
    expect(first.run.merge?.pulls.map((p) => [p.service, p.state])).toEqual([
      ["api", "merging"],
      ["web", "open"],
    ]);
    const apiMerged = mergeAnswered(
      first.run,
      "api",
      { merged: "c-api" },
      ctx(),
    );
    expect(types(apiMerged)).toEqual(["pull-request.merged"]);
    const second = decideMerge(
      apiMerged.run,
      observe(pr(1, { state: "merged", mergeCommit: "c-api" }), pr(2)),
      ctx(),
    );
    expect(second.action).toMatchObject({ kind: "merge", service: "web" });
    const all = mergeAnswered(second.run, "web", { merged: "c-web" }, ctx());
    expect(types(all)).toEqual([
      "pull-request.merged",
      "execution-step.ended",
      "execution-run.finished",
    ]);
    expect(all.run.state).toBe("finished");
    expect(all.facts.at(-1)?.payload).toMatchObject({ merged: ["api", "web"] });
  });

  test("one not ready holds both: nothing merges", () => {
    const pending = decideMerge(
      inMerge(),
      observe(pr(1), pr(2, { checks: [{ name: "ci", state: "pending" }] })),
      ctx(),
    );
    expect(pending.action).toEqual({ kind: "none" });
    for (const change of [{ mergeable: null }, { blocked: true }] as const)
      expect(
        decideMerge(inMerge(), observe(pr(1), pr(2, change)), ctx()).action,
      ).toEqual({
        kind: "none",
      });
  });

  test("a repository with no checks configured is ready once mergeable", () => {
    const d = decideMerge(
      inMerge(),
      observe(pr(1, { checks: [] }), pr(2, { checks: [] })),
      ctx(),
    );
    expect(d.action).toMatchObject({ kind: "merge", service: "api" });
  });

  test("a service with no open pull request takes no part; none at all cancels", () => {
    const only = decideMerge(inMerge(), observe(null, pr(2)), ctx());
    expect(only.run.merge?.pulls.map((p) => p.service)).toEqual(["web"]);
    expect(only.action).toMatchObject({ kind: "merge", service: "web" });
    const none = valid(decideMerge(inMerge(), observe(null, null), ctx()));
    expect(none.run.state).toBe("cancelled");
    expect(none.run.ended?.kind).toBe("nothing-to-merge");
  });

  test("the approval is checked again before a merge (FR-008)", () => {
    const d = valid(
      decideMerge(
        inMerge(),
        observe(pr(1), pr(2), { refused: "stale plan" }),
        ctx(),
      ),
    );
    expect(d.action).toEqual({ kind: "none" });
    expect(d.run.ended).toMatchObject({
      kind: "approval",
      reason: "stale plan",
    });
  });
});

describe("behind, conflicts and failing checks (FR-014, FR-015)", () => {
  test("a failed status wins over an aggregate hold or behind update", () => {
    for (const change of [{ blocked: true }, { behind: true }] as const) {
      const decision = decideMerge(
        inMerge(),
        observe(
          pr(1, { ...change, checks: [{ name: "ci", state: "failed" }] }),
          pr(2),
        ),
        ctx(),
      );
      expect(decision.action).toEqual({ kind: "none" });
      expect(JSON.stringify(decision.facts)).toContain("the check ci failed");
    }
  });

  test("behind still requests an update when mergeability is unknown", () => {
    const decision = decideMerge(
      inMerge(),
      observe(pr(1, { behind: true, mergeable: null }), pr(2)),
      ctx(),
    );
    expect(decision.action).toMatchObject({ kind: "update", service: "api" });
  });

  test("only behind: the branch is updated once per head, then observed again", () => {
    const d = decideMerge(
      inMerge(),
      observe(pr(1, { behind: true }), pr(2)),
      ctx(),
    );
    expect(d.action).toMatchObject({
      kind: "update",
      service: "api",
      head: "head-1",
    });
    const updated = updateAnswered(d.run, "api", "updated", ctx());
    expect(types(updated)).toEqual(["pull-request.branch-updated"]);
    const again = decideMerge(
      updated.run,
      observe(pr(1, { behind: true }), pr(2)),
      ctx(),
    );
    expect(again.action).toEqual({ kind: "none" });
    const refused = updateAnswered(d.run, "api", { refused: "422" }, ctx());
    expect(refused.facts).toEqual([]);
  });

  test("a conflict goes back to implement, counted, asking the Runner to bring the base in", () => {
    const d = valid(
      decideMerge(
        inMerge(),
        observe(pr(1, { mergeable: false }), pr(2)),
        ctx(),
      ),
    );
    expect(types(d)).toEqual([
      "execution-step.ended",
      "execution-step.sent-back",
    ]);
    expect(d.run.step).toBe(0);
    expect(d.run.returns).toEqual({ implement: 1 });
    expect(d.run.carried).toMatchObject({ from: "merge", prepare: "update" });
    expect(d.run.carried?.reason).toContain(
      "api pull request #1 has a conflict",
    );
    expect(d.run.merge).toBeNull();
  });

  test("a failing check goes back the same way, naming the repository and the check", () => {
    const d = decideMerge(
      inMerge(),
      observe(pr(1), pr(2, { checks: [{ name: "lint", state: "failed" }] })),
      ctx(),
    );
    expect(d.run.carried?.reason).toBe(
      "web pull request #2: the check lint failed",
    );
  });

  test("after a partial merge, a conflict stops the run for a person instead", () => {
    const first = decideMerge(inMerge(), observe(pr(1), pr(2)), ctx());
    const merged = mergeAnswered(first.run, "api", { merged: "c" }, ctx());
    const d = valid(
      decideMerge(
        merged.run,
        observe(
          pr(1, { state: "merged", mergeCommit: "c" }),
          pr(2, { mergeable: false }),
        ),
        ctx(),
      ),
    );
    expect(d.run.state).toBe("stopped");
    expect(d.run.ended?.kind).toBe("partial-merge");
    expect(d.facts.at(-1)?.payload).toMatchObject({ merged: ["api"] });
  });
});

describe("unknown outcomes and waiting (FR-016 to FR-018, CI-003)", () => {
  test("a lost merge answer is resolved from the code host: merged is recorded with its commit", () => {
    const first = decideMerge(inMerge(), observe(pr(1), pr(2)), ctx());
    const lost = mergeAnswered(first.run, "api", { unknown: "timeout" }, ctx());
    expect(lost.run.merge?.pulls[0]?.state).toBe("merging");
    const resolved = decideMerge(
      lost.run,
      observe(pr(1, { state: "merged", mergeCommit: "c-lost" }), pr(2)),
      ctx(),
    );
    expect(types(resolved)).toEqual(["pull-request.merged"]);
    expect(resolved.facts[0]?.payload).toMatchObject({ commit: "c-lost" });
    expect(resolved.action).toMatchObject({ kind: "merge", service: "web" });
  });

  test("a lost merge answer on a pull request still open merges it again", () => {
    const first = decideMerge(inMerge(), observe(pr(1), pr(2)), ctx());
    const lost = mergeAnswered(first.run, "api", { unknown: "timeout" }, ctx());
    const again = decideMerge(lost.run, observe(pr(1), pr(2)), ctx());
    expect(again.facts).toEqual([]);
    expect(again.action).toMatchObject({ kind: "merge", service: "api" });
  });

  test("a lost merge answer that cannot be checked stops the run for a person", () => {
    const first = decideMerge(inMerge(), observe(pr(1), pr(2)), ctx());
    const lost = mergeAnswered(first.run, "api", { unknown: "timeout" }, ctx());
    const d = valid(
      decideMerge(lost.run, observe({ unreachable: "down" }, pr(2)), ctx()),
    );
    expect(d.run.state).toBe("stopped");
    expect(d.run.ended?.kind).toBe("merge-unknown");
    expect(d.action).toEqual({ kind: "none" });
    expect(types(d)).toEqual(["execution-step.ended", "execution-run.stopped"]);
  });

  test("an unreachable code host means waiting, until the wait time passes", () => {
    const run = inMerge();
    const waiting = decideMerge(
      run,
      observe({ unreachable: "down" }, pr(2)),
      ctx(60),
    );
    expect(waiting.run).toBe(run);
    expect(waiting.action).toEqual({ kind: "none" });
    const late = valid(
      decideMerge(
        run,
        observe({ unreachable: "down" }, pr(2)),
        ctx(61 * 60 + 2),
      ),
    );
    expect(late.run.state).toBe("cancelled");
    expect(late.run.ended?.kind).toBe("merge-timeout");
  });

  test("three refused merges cancel while nothing merged; after a partial merge they stop", () => {
    let run = inMerge();
    for (let i = 0; i < 2; i += 1) {
      const d = decideMerge(run, observe(pr(1), pr(2)), ctx());
      run = mergeAnswered(d.run, "api", { refused: "405" }, ctx()).run;
      expect(run.state).toBe("going");
    }
    const third = decideMerge(run, observe(pr(1), pr(2)), ctx());
    const cancelled = mergeAnswered(
      third.run,
      "api",
      { refused: "405" },
      ctx(),
    );
    expect(cancelled.run.ended?.kind).toBe("merge-refused");
  });

  test("a pull request closed without merging after it was found cancels the run", () => {
    const first = decideMerge(
      inMerge(),
      observe(pr(1, { blocked: true }), pr(2)),
      ctx(),
    );
    expect(first.run.merge?.observed).toBe(true);
    const closed = decideMerge(
      first.run,
      observe(pr(1, { state: "closed" }), pr(2)),
      ctx(),
    );
    expect(closed.run.state).toBe("cancelled");
    expect(closed.run.ended?.reason).toContain("closed without merging");
  });

  test("a pull request merged by someone else while the other waits is kept, and a timeout then stops for a person", () => {
    const pending = pr(2, { checks: [{ name: "ci", state: "pending" }] });
    const first = decideMerge(inMerge(), observe(pr(1), pending), ctx());
    expect(first.action).toEqual({ kind: "none" });
    const externally = pr(1, { state: "merged", mergeCommit: "c-ext" });
    const kept = valid(
      decideMerge(first.run, observe(externally, pending), ctx()),
    );
    expect(types(kept)).toEqual(["pull-request.merged"]);
    expect(kept.run.merge?.pulls[0]?.state).toBe("merged");
    const unreachableToo = decideMerge(
      first.run,
      observe(externally, { unreachable: "down" }),
      ctx(),
    );
    expect(unreachableToo.run.merge?.pulls[0]?.state).toBe("merged");
    const late = valid(
      decideMerge(first.run, observe(externally, pending), ctx(61 * 60 + 2)),
    );
    expect(late.run.state).toBe("stopped");
    expect(late.run.ended?.kind).toBe("partial-merge");
    expect(late.facts.at(-1)?.payload).toMatchObject({ merged: ["api"] });
  });

  test("past the wait time a branch still behind is not updated again: the run is cancelled", () => {
    const run = inMerge();
    const d = valid(
      decideMerge(
        run,
        observe(pr(1, { behind: true }), pr(2)),
        ctx(61 * 60 + 2),
      ),
    );
    expect(d.action).toEqual({ kind: "none" });
    expect(d.run.ended?.kind).toBe("merge-timeout");
  });

  test("an update that never reached the code host is asked again at the same head", () => {
    const d = decideMerge(
      inMerge(),
      observe(pr(1, { behind: true }), pr(2)),
      ctx(),
    );
    const lost = updateAnswered(
      d.run,
      "api",
      { unreachable: "timeout" },
      ctx(),
    );
    expect(lost.run.merge?.pulls[0]?.updateAskedAt).toBeNull();
    const again = decideMerge(
      lost.run,
      observe(pr(1, { behind: true }), pr(2)),
      ctx(),
    );
    expect(again.action).toMatchObject({ kind: "update", service: "api" });
  });

  test("the merge state starts again each time the run enters the merge step", () => {
    const back = decideMerge(
      inMerge(),
      observe(pr(1, { mergeable: false }), pr(2)),
      ctx(),
    );
    expect(back.run.merge).toBeNull();
  });
});
