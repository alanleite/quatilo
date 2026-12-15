// The merge step: from what the code host shows of the artifact's pull
// requests, what to do now (docs/architecture/orchestrator.md, "Merge";
// specs/016-orchestrator/spec.md FR-013 to FR-018, research R6, R7, R13).
import { type Approval, isRefusedApproval } from "./approval.ts";
import {
  andThen,
  type Context,
  type Decided,
  endMergeStep,
  endRun,
  finishRun,
  sendBack,
  stopUnknown,
  withTaker,
} from "./decisions.ts";
import { runFact } from "./facts.ts";
import {
  type CancelKind,
  currentStep,
  type ExecutionRun,
  type MergePolicy,
  type MergeState,
  type Pull,
  type RolloutStopKind,
  waitingForRolloutCheck,
} from "./run.ts";

export type Check = Readonly<{
  name: string;
  state: "passed" | "failed" | "pending";
}>;

export type PullRequest = Readonly<{
  number: number;
  url: string;
  head: string;
  state: "open" | "closed" | "merged";
  mergeCommit: string | null;
  /** Null while the code host has not computed it. */
  mergeable: boolean | null;
  behind: boolean;
  blocked: boolean;
  review: "required" | "changes-requested" | "approved" | null;
  checks: readonly Check[];
}>;

export type Unreachable = Readonly<{ unreachable: string }>;

export const isUnreachable = (value: unknown): value is Unreachable =>
  typeof value === "object" && value !== null && "unreachable" in value;

/** What the code host showed for one service: its pull request, none, or nothing known. */
export type Seen = PullRequest | null | Unreachable;

export type MergeObservation = Readonly<{
  /**
   * Before the step found its pull requests: each declared service, in the
   * order of their dependencies, with the open pull request on the branch.
   * After: each pull request the step holds, read again by its number.
   */
  entries: readonly Readonly<{
    service: string;
    repository: string;
    policy?: MergePolicy;
    seen: Seen;
  }>[];
  approval: Approval;
  rollout?: Readonly<
    | {
        kind: "checked";
        generation: string;
        observed: readonly Readonly<{
          capability: "flags" | "metrics";
          data: unknown;
        }>[];
      }
    | { kind: "blocked"; reason: string }
  >;
}>;

export type MergeAction =
  | Readonly<{ kind: "none" }>
  | Readonly<{
      kind: "update" | "merge";
      service: string;
      repository: string;
      number: number;
      head: string;
      attempt?: string;
      policy?: MergePolicy;
    }>;

export type MergeDecided = Decided & Readonly<{ action: MergeAction }>;

const none: MergeAction = { kind: "none" };
const withNone = (d: Decided): MergeDecided => ({ ...d, action: none });

type Ctx = ReturnType<typeof withTaker>;

const describe = (p: Pull) => `${p.service} pull request #${p.number}`;

function setPull(run: ExecutionRun, pull: Pull): ExecutionRun {
  const merge = run.merge as MergeState;
  return {
    ...run,
    merge: {
      ...merge,
      pulls: merge.pulls.map((p) => (p.service === pull.service ? pull : p)),
    },
  };
}

/** Records a pull request merged, with its fact. */
function recordMerged(
  run: ExecutionRun,
  pull: Pull,
  commit: string,
  ctx: Ctx,
): Decided {
  const { checked, ...target } = pull;
  const merged: Pull = {
    ...target,
    state: "merged",
    commit,
    ...(pull.state === "merging" && checked?.head === pull.head
      ? { checked }
      : {}),
  };
  const next = setPull(run, merged);
  return {
    run: next,
    facts: [
      runFact(
        next,
        "pull-request.merged",
        { id: ctx.take(), time: ctx.now },
        {
          service: pull.service,
          repository: pull.repository,
          number: pull.number,
          url: pull.url,
          commit,
        },
      ),
    ],
    work: [],
  };
}

/** Ends the merge step failed and the run with it: cancelled, or stopped when something merged. */
function failMerge(
  run: ExecutionRun,
  kind: CancelKind,
  reason: string,
  ctx: Ctx,
): Decided {
  return andThen(endMergeStep(run, { outcome: "failed", reason }, ctx), (r) =>
    endRun(r, { kind, reason }, ctx),
  );
}

/** Finishes the step and the run when every pull request merged. */
function finishIfAllMerged(run: ExecutionRun, ctx: Ctx): Decided | null {
  const pulls = run.merge?.pulls ?? [];
  if (pulls.length === 0 || pulls.some((p) => p.state !== "merged"))
    return null;
  if (
    run.execution.rollout !== undefined &&
    pulls.some((pull) => pull.checked?.head !== pull.head)
  )
    return stopUnknown(
      run,
      "a merged pull request has no checked merge intent",
      ctx,
    );
  return andThen(endMergeStep(run, { outcome: "done" }, ctx), (r) =>
    finishRun(r, ctx),
  );
}

const nothingDecided = (run: ExecutionRun): Decided => ({
  run,
  facts: [],
  work: [],
});

function rolloutWaitChanged(
  run: ExecutionRun,
  pending: Readonly<{ kind: RolloutStopKind; reason: string }> | null,
  ctx: Ctx,
): Decided {
  const next: ExecutionRun =
    pending === null
      ? { ...run, state: "going", ended: null, endedAt: null }
      : {
          ...run,
          state: "stopped",
          ended: { ...pending, need: null },
          endedAt: ctx.now,
        };
  return {
    run: next,
    facts: [
      runFact(
        next,
        "execution-rollout.wait-changed",
        { id: ctx.take(), time: ctx.now },
        { pending },
      ),
    ],
    work: [],
  };
}

const why = (p: PullRequest): string[] => [
  ...(p.mergeable === null ? ["its mergeability is not known yet"] : []),
  ...(p.blocked ? ["the code host's rules hold it"] : []),
  ...p.checks
    .filter((c) => c.state === "pending")
    .map((c) => `the check ${c.name} has not reported`),
];

const isReady = (p: PullRequest) =>
  p.state === "open" &&
  p.mergeable === true &&
  !p.behind &&
  !p.blocked &&
  p.review !== "required" &&
  p.review !== "changes-requested" &&
  p.checks.every((c) => c.state === "passed");

function openPullMerges(pulls: readonly Pull[], observation: MergeObservation) {
  return pulls.flatMap((pull) => {
    const seen = observation.entries.find(
      (entry) => entry.service === pull.service,
    )?.seen;
    return pull.state === "open" &&
      seen != null &&
      !isUnreachable(seen) &&
      seen.state === "merged"
      ? [{ pull, seen }]
      : [];
  });
}

/** One observation of the merge step's pull requests, and what to do now. */
export function decideMerge(
  run: ExecutionRun,
  observation: MergeObservation,
  context: Context,
): MergeDecided {
  const step = currentStep(run);
  if (
    waitingForRolloutCheck(run) &&
    run.merge !== null &&
    step?.kind === "merge"
  )
    return withActionAfter(
      nothingDecided(run),
      observation,
      step.waitMinutes,
      withTaker(context),
    );
  if (run.state !== "going" || run.merge === null || step?.kind !== "merge")
    return withNone(nothingDecided(run));
  const merge = run.merge;
  const entries = merge.observed
    ? observation.entries.filter((e) =>
        merge.pulls.some(
          (p) => p.service === e.service && p.state !== "merged",
        ),
      )
    : observation.entries;
  const review = entries.some(
    (e) =>
      e.seen !== null &&
      !isUnreachable(e.seen) &&
      e.seen.state === "open" &&
      (e.seen.review === "required" || e.seen.review === "changes-requested"),
  );
  const unknown = entries.some(
    (e) => isUnreachable(e.seen) || (merge.observed && e.seen === null),
  );
  const paused = merge.reviewPausedAt != null;
  const nextPaused = review || (unknown && paused);
  if (paused === nextPaused)
    return decideObservedMerge(run, observation, context);
  const startedAt =
    !nextPaused && merge.reviewPausedAt != null
      ? new Date(
          Date.parse(merge.startedAt) +
            Math.max(
              0,
              Date.parse(context.now) - Date.parse(merge.reviewPausedAt),
            ),
        ).toISOString()
      : merge.startedAt;
  const next = {
    ...run,
    merge: {
      ...merge,
      startedAt,
      reviewPausedAt: nextPaused ? context.now : null,
    },
  };
  const ctx = withTaker(context);
  const fact = runFact(
    next,
    "execution-review.wait-changed",
    { id: ctx.take(), time: ctx.now },
    { waiting: nextPaused },
  );
  const decided = decideObservedMerge(next, observation, {
    ...context,
    ids: context.ids.slice(1),
  });
  return { ...decided, facts: [fact, ...decided.facts] };
}

function decideObservedMerge(
  run: ExecutionRun,
  observation: MergeObservation,
  context: Context,
): MergeDecided {
  const ctx = withTaker(context);
  const step = currentStep(run);
  if (run.state !== "going" || step?.kind !== "merge" || run.merge === null)
    return withNone(nothingDecided(run));
  const seenOf = (service: string): Seen =>
    observation.entries.find((e) => e.service === service)?.seen ?? {
      unreachable: "not observed",
    };

  const merging = run.merge.pulls.find((p) => p.state === "merging");
  if (merging === undefined)
    return withActionAfter(
      nothingDecided(run),
      observation,
      step.waitMinutes,
      ctx,
    );
  const seen = seenOf(merging.service);
  if (
    run.execution.rollout !== undefined &&
    openPullMerges(run.merge.pulls, observation).length > 0
  ) {
    const recorded =
      merging.checked?.head === merging.head &&
      seen !== null &&
      !isUnreachable(seen) &&
      seen.number === merging.number &&
      seen.state === "merged" &&
      seen.head === merging.head &&
      seen.mergeCommit
        ? recordMerged(run, merging, seen.mergeCommit, ctx)
        : nothingDecided(run);
    return withActionAfter(recorded, observation, step.waitMinutes, ctx);
  }
  if (
    run.execution.rollout !== undefined &&
    merging.checked?.head !== merging.head
  )
    return withNone(
      stopUnknown(run, "the pending merge has no matching checked intent", ctx),
    );
  if (seen === null || isUnreachable(seen)) {
    const reason = `the merge of the ${describe(merging)} has an unknown outcome and the code host cannot be read: ${seen === null ? "not found" : seen.unreachable}`;
    return withNone(
      andThen(endMergeStep(run, { outcome: "failed", reason }, ctx), (r) =>
        stopUnknown(r, reason, ctx),
      ),
    );
  }
  if (
    run.execution.rollout !== undefined &&
    (seen.number !== merging.number ||
      (seen.state === "merged" && seen.head !== merging.head))
  ) {
    const reason =
      "the code host shows a different pull request or head than the checked merge";
    const recorded =
      seen.state === "merged" &&
      seen.number === merging.number &&
      seen.mergeCommit
        ? recordMerged(
            run,
            { ...merging, head: seen.head },
            seen.mergeCommit,
            ctx,
          )
        : nothingDecided(run);
    return withNone(
      andThen(recorded, (r) =>
        rolloutWaitChanged(r, { kind: "external-merge", reason }, ctx),
      ),
    );
  }
  if (
    run.execution.rollout !== undefined &&
    seen.state === "merged" &&
    !seen.mergeCommit
  )
    return withNone(
      stopUnknown(run, "the code host did not confirm the merge commit", ctx),
    );
  const { checked: _checked, ...reopened } = merging;
  const decided =
    seen.state === "merged"
      ? recordMerged(run, merging, seen.mergeCommit ?? seen.head, ctx)
      : nothingDecided(
          setPull(run, { ...reopened, state: "open", head: seen.head }),
        );
  if (run.execution.rollout !== undefined) {
    if (isRefusedApproval(observation.approval)) {
      const reason = observation.approval.refused;
      return withNone(andThen(decided, (r) => stopUnknown(r, reason, ctx)));
    }
    const finished = finishIfAllMerged(decided.run, ctx);
    return finished === null
      ? withNone(decided)
      : withNone(andThen(decided, () => finished));
  }
  return withActionAfter(decided, observation, step.waitMinutes, ctx);
}

function withActionAfter(
  before: Decided,
  observation: MergeObservation,
  waitMinutes: number,
  ctx: Ctx,
): MergeDecided {
  const run = before.run;
  const merge = run.merge as MergeState;
  const seenOf = (service: string): Seen =>
    observation.entries.find((e) => e.service === service)?.seen ?? {
      unreachable: "not observed",
    };
  const timedOut =
    merge.reviewPausedAt == null &&
    Date.parse(ctx.now) - Date.parse(merge.startedAt) > waitMinutes * 60_000;
  /** Waits from `base`, the decision so far, or ends the step when its wait passed. */
  const wait = (base: Decided, reasons: readonly string[]): MergeDecided =>
    timedOut
      ? withNone(
          andThen(base, (r) =>
            failMerge(
              r,
              "merge-timeout",
              `the pull requests were not ready within ${waitMinutes} minutes${reasons.length > 0 ? `: ${reasons.join("; ")}` : ""}`,
              ctx,
            ),
          ),
        )
      : withNone(base);

  if (!merge.observed) {
    const external =
      run.execution.rollout === undefined
        ? undefined
        : observation.entries.find(
            (entry) =>
              entry.seen !== null &&
              !isUnreachable(entry.seen) &&
              entry.seen.state === "merged",
          );
    if (external !== undefined) {
      const seen = external.seen as PullRequest;
      const pull: Pull = {
        service: external.service,
        repository: external.repository,
        number: seen.number,
        url: seen.url,
        head: seen.head,
        updateAskedAt: null,
        state: "open",
        commit: null,
      };
      const recorded = recordMerged(
        { ...run, merge: { ...merge, observed: true, pulls: [pull] } },
        pull,
        seen.mergeCommit ?? seen.head,
        ctx,
      );
      const reason =
        "a pull request was merged outside the Orchestrator without a checked merge intent";
      return withNone(
        andThen(recorded, (r) =>
          rolloutWaitChanged(r, { kind: "external-merge", reason }, ctx),
        ),
      );
    }
    const unreachable = observation.entries.filter((e) =>
      isUnreachable(e.seen),
    );
    if (unreachable.length > 0)
      return wait(
        before,
        unreachable.map(
          (e) =>
            `the code host cannot be read for ${e.service}: ${(e.seen as { unreachable: string }).unreachable}`,
        ),
      );
    const found = observation.entries.flatMap((e) =>
      e.seen !== null && !isUnreachable(e.seen) && e.seen.state === "open"
        ? [
            {
              service: e.service,
              repository: e.repository,
              number: e.seen.number,
              url: e.seen.url,
              head: e.seen.head,
              updateAskedAt: null,
              state: "open" as const,
              commit: null,
              ...(e.policy === undefined ? {} : { policy: e.policy }),
            } satisfies Pull,
          ]
        : [],
    );
    if (found.length === 0)
      return withNone(
        andThen(before, (r) =>
          failMerge(
            r,
            "nothing-to-merge",
            "no repository has an open pull request on the artifact's branch",
            ctx,
          ),
        ),
      );
    return withActionAfter(
      {
        ...before,
        run: { ...run, merge: { ...merge, observed: true, pulls: found } },
      },
      observation,
      waitMinutes,
      ctx,
    );
  }

  const mergedMeanwhile = openPullMerges(merge.pulls, observation);
  const recorded = mergedMeanwhile.reduce(
    (acc, { pull, seen }) =>
      andThen(acc, (r) => {
        if (run.execution.rollout !== undefined && !seen.mergeCommit)
          return nothingDecided(r);
        const merged =
          run.execution.rollout === undefined
            ? pull
            : { ...pull, head: seen.head };
        return recordMerged(r, merged, seen.mergeCommit ?? seen.head, ctx);
      }),
    before,
  );
  if (run.execution.rollout !== undefined && mergedMeanwhile.length > 0) {
    const reason =
      "a pull request was merged outside the Orchestrator without a checked merge intent";
    return withNone(
      andThen(recorded, (r) =>
        rolloutWaitChanged(r, { kind: "external-merge", reason }, ctx),
      ),
    );
  }
  if (waitingForRolloutCheck(run)) {
    if (
      observation.rollout?.kind !== "checked" ||
      isRefusedApproval(observation.approval)
    )
      return withNone(before);
    const paused = Math.max(
      0,
      Date.parse(ctx.now) - Date.parse(run.endedAt ?? ctx.now),
    );
    return withNone(
      rolloutWaitChanged(
        {
          ...run,
          merge: {
            ...merge,
            startedAt: new Date(
              Date.parse(merge.startedAt) + paused,
            ).toISOString(),
          },
        },
        null,
        ctx,
      ),
    );
  }
  const finished = finishIfAllMerged(recorded.run, ctx);
  if (finished !== null) return withNone(andThen(recorded, () => finished));

  const open = (recorded.run.merge as MergeState).pulls.filter(
    (p) => p.state === "open",
  );
  const observed = open.map((p) => ({ pull: p, seen: seenOf(p.service) }));
  const closed = observed.filter(
    (o) =>
      o.seen !== null && !isUnreachable(o.seen) && o.seen.state === "closed",
  );
  if (closed.length > 0)
    return withNone(
      andThen(recorded, (r) =>
        failMerge(
          r,
          "failed",
          `${closed.map((o) => describe(o.pull)).join(", ")} closed without merging`,
          ctx,
        ),
      ),
    );
  const unreachable = observed.filter(
    (o) => o.seen === null || isUnreachable(o.seen),
  );
  const readable = observed.flatMap((o) =>
    o.seen !== null && !isUnreachable(o.seen)
      ? [{ pull: { ...o.pull, head: o.seen.head }, seen: o.seen }]
      : [],
  );
  const withHeads: Decided = {
    ...recorded,
    run: readable.reduce((r, o) => setPull(r, o.pull), recorded.run),
  };

  const broken = readable.flatMap((o) => [
    ...(o.seen.mergeable === false
      ? [`${describe(o.pull)} has a conflict with its base branch`]
      : []),
    ...o.seen.checks
      .filter((c) => c.state === "failed")
      .map((c) => `${describe(o.pull)}: the check ${c.name} failed`),
  ]);
  if (broken.length > 0) {
    const reason = broken.join("; ");
    if (withHeads.run.merge?.pulls.some((p) => p.state === "merged"))
      return withNone(
        andThen(withHeads, (r) => failMerge(r, "failed", reason, ctx)),
      );
    return withNone(
      andThen(withHeads, (r) =>
        andThen(endMergeStep(r, { outcome: "failed", reason }, ctx), (s) =>
          sendBack(s, { reason, prepare: "update" }, ctx),
        ),
      ),
    );
  }
  if (unreachable.length > 0)
    return wait(
      withHeads,
      unreachable.map(
        (o) =>
          `the code host cannot be read for ${describe(o.pull)}${isUnreachable(o.seen) ? `: ${o.seen.unreachable}` : ""}`,
      ),
    );

  const behind = readable.find(
    (o) =>
      o.seen.behind &&
      o.seen.mergeable !== false &&
      o.pull.updateAskedAt !== o.seen.head,
  );
  if (behind !== undefined && !timedOut) {
    const asked: Pull = { ...behind.pull, updateAskedAt: behind.seen.head };
    return {
      ...withHeads,
      run: setPull(withHeads.run, asked),
      action: {
        kind: "update",
        service: asked.service,
        repository: asked.repository,
        number: asked.number,
        head: asked.head,
      },
    };
  }

  if (readable.every((o) => isReady(o.seen))) {
    if (isRefusedApproval(observation.approval))
      return withNone(
        andThen(withHeads, (r) =>
          failMerge(
            r,
            "approval",
            (observation.approval as { refused: string }).refused,
            ctx,
          ),
        ),
      );
    const next = readable[0];
    if (next === undefined) return withNone(withHeads);
    const check = observation.rollout;
    if (run.execution.rollout !== undefined && check?.kind !== "checked") {
      const reason =
        check?.reason ?? "the rollout resource check is unavailable";
      return withNone(
        andThen(withHeads, (r) =>
          rolloutWaitChanged(r, { kind: "resource-check", reason }, ctx),
        ),
      );
    }
    const checked =
      check?.kind === "checked"
        ? {
            attempt: ctx.take(),
            head: next.pull.head,
            generation: check.generation,
            observed: check.observed,
          }
        : undefined;
    const merging: Pull = {
      ...next.pull,
      state: "merging",
      ...(checked === undefined ? {} : { checked }),
    };
    return {
      ...withHeads,
      run: setPull(withHeads.run, merging),
      action: {
        kind: "merge",
        service: merging.service,
        repository: merging.repository,
        number: merging.number,
        head: merging.head,
        ...(merging.policy === undefined ? {} : { policy: merging.policy }),
        ...(checked === undefined ? {} : { attempt: checked.attempt }),
      },
    };
  }
  return wait(
    withHeads,
    readable.flatMap((o) =>
      why(o.seen).map((w) => `${describe(o.pull)}: ${w}`),
    ),
  );
}

/** The code host's answer to a merge the step asked for. */
export type MergeAnswer =
  | Readonly<{ merged: string }>
  | Readonly<{ refused: string }>
  | Readonly<{ unknown: string }>;

export const mergeRefusalLimit = 3;

export function mergeAnswered(
  run: ExecutionRun,
  service: string,
  answer: MergeAnswer,
  context: Context,
  refusedApproval?: string,
): Decided {
  const ctx = withTaker(context);
  const pull = run.merge?.pulls.find((p) => p.service === service);
  if (pull?.state !== "merging") return nothingDecided(run);
  if (run.state === "stopped" && run.ended?.kind === "external-merge")
    return "merged" in answer && pull.checked?.head === pull.head
      ? recordMerged(run, pull, answer.merged, ctx)
      : nothingDecided(run);
  if (run.state !== "going") return nothingDecided(run);
  if ("unknown" in answer) return nothingDecided(run);
  if (run.execution.rollout !== undefined && pull.checked?.head !== pull.head)
    return stopUnknown(
      run,
      "the pending merge has no matching checked intent",
      ctx,
    );
  if ("merged" in answer) {
    const merged = recordMerged(run, pull, answer.merged, ctx);
    if (refusedApproval !== undefined)
      return andThen(merged, (r) => stopUnknown(r, refusedApproval, ctx));
    const finished = finishIfAllMerged(merged.run, ctx);
    return finished === null ? merged : andThen(merged, () => finished);
  }
  const merge = run.merge as MergeState;
  const refusals = merge.refusals + 1;
  const { checked: _checked, ...reopenedPull } = pull;
  const reopened: ExecutionRun = {
    ...run,
    merge: {
      ...merge,
      refusals,
      pulls: merge.pulls.map((p) =>
        p.service === service ? { ...reopenedPull, state: "open" } : p,
      ),
    },
  };
  return refusals >= mergeRefusalLimit
    ? failMerge(
        reopened,
        "merge-refused",
        `the code host refused ${mergeRefusalLimit} merges; the last, of the ${describe(pull)}: ${answer.refused}`,
        ctx,
      )
    : nothingDecided(reopened);
}

/** The code host's answer to an update of a branch. */
export type UpdateAnswer =
  | "updated"
  | Readonly<{ refused: string }>
  | Unreachable;

export function updateAnswered(
  run: ExecutionRun,
  service: string,
  answer: UpdateAnswer,
  context: Context,
): Decided {
  const ctx = withTaker(context);
  const pull = run.merge?.pulls.find((p) => p.service === service);
  if (run.state !== "going" || pull === undefined) return nothingDecided(run);
  if (isUnreachable(answer))
    return nothingDecided(setPull(run, { ...pull, updateAskedAt: null }));
  if (answer !== "updated") return nothingDecided(run);
  return {
    run,
    facts: [
      runFact(
        run,
        "pull-request.branch-updated",
        { id: ctx.take(), time: ctx.now },
        {
          service: pull.service,
          repository: pull.repository,
          number: pull.number,
          url: pull.url,
        },
      ),
    ],
    work: [],
  };
}
