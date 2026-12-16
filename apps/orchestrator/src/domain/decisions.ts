// Every decision on an execution run: start it, dispatch its current step,
// take a step's end, send it back within the limit, and end it
// (docs/architecture/orchestrator.md, "An execution, step by step", "How a
// step ends", "Two ways to recover"; specs/016-orchestrator/data-model.md).
// A decision takes the run and data and returns the new run, the facts to
// write and the work to enqueue.
import type { SessionModels } from "@quatilo/contracts";
import {
  type Approval,
  type ApprovedVersion,
  isRefusedApproval,
  type RolloutIdentity,
  sameRolloutIdentity,
} from "./approval.ts";
import { type Event, runFact } from "./facts.ts";
import type { Need, StepOutcome } from "./outcome.ts";
import { type PullRequestContext, pullRequestText } from "./pull-request.ts";
import { sessionRunEvent } from "./request.ts";
import {
  branchOf,
  type CancelKind,
  type Cause,
  currentStep,
  type ExecutionRun,
  mergedServices,
  type Note,
  type Prepare,
  type StepStart,
} from "./run.ts";
import type { Execution, Listener, Step } from "./workspace.ts";

export type Context = Readonly<{ now: string; ids: readonly string[] }>;

export type Decided = Readonly<{
  run: ExecutionRun;
  facts: readonly Event[];
  work: readonly Event[];
}>;

type Ctx = Readonly<{ now: string; take: () => string }>;

/** Takes the context's ids one at a time; running out is a defect. */
export function withTaker(ctx: Context): Ctx {
  let next = 0;
  return {
    now: ctx.now,
    take: () => {
      const id = ctx.ids[next];
      if (id === undefined) throw new Error("a decision ran out of ids");
      next += 1;
      return id;
    },
  };
}

const nothing = (run: ExecutionRun): Decided => ({ run, facts: [], work: [] });

export const andThen = (
  first: Decided,
  next: (run: ExecutionRun) => Decided,
): Decided => {
  const second = next(first.run);
  return {
    run: second.run,
    facts: [...first.facts, ...second.facts],
    work: [...first.work, ...second.work],
  };
};

/** A new run, going, its steps waiting for dispatch, with its `execution-run.started` fact. */
function newRun(
  input: Readonly<{
    execution: Execution;
    artifact: string;
    flowRun: string;
    cause: Cause;
    notes: readonly Note[];
  }>,
  ctx: Ctx,
): Decided {
  const run: ExecutionRun = {
    id: ctx.take(),
    artifact: input.artifact,
    flowRun: input.flowRun,
    execution: input.execution,
    cause: input.cause,
    notes: input.notes,
    branch: branchOf(input.artifact),
    state: "going",
    step: 0,
    waiting: null,
    merge: null,
    returns: {},
    carried: null,
    starts: [],
    ended: null,
    startedAt: ctx.now,
    endedAt: null,
    revision: 0,
  };
  const cause =
    input.cause.kind === "listener"
      ? { kind: "listener", listener: input.cause.listener }
      : {
          kind: "restart",
          executionRun: input.cause.executionRun,
          by: input.cause.by,
        };
  return {
    run,
    facts: [
      runFact(
        run,
        "execution-run.started",
        { id: ctx.take(), time: ctx.now, causedBy: input.cause.fact },
        {
          execution: {
            id: input.execution.id,
            name: input.execution.name,
            version: input.execution.version,
          },
          branch: run.branch,
          cause,
        },
      ),
    ],
    work: [],
  };
}

/** Starts an execution run on the artifact of a listener's fact; its steps wait for dispatch. */
export function startRun(
  input: Readonly<{
    listener: Listener;
    execution: Execution;
    artifact: string;
    flowRun: string;
    fact: string;
  }>,
  context: Context,
): Decided {
  return newRun(
    {
      execution: input.execution,
      artifact: input.artifact,
      flowRun: input.flowRun,
      cause: {
        kind: "listener",
        listener: input.listener.id,
        fact: input.fact,
      },
      notes: [],
    },
    withTaker(context),
  );
}

/**
 * Starts a new execution run, with a new id, from a person's request to run
 * `source` again from scratch: the same artifact, flow run and execution,
 * as the workspace holds it now, and the notes of every request on the
 * artifact. Its first session step prepares the branch from the base, and
 * `source` is left as it was.
 */
export function restartRun(
  source: ExecutionRun,
  input: Readonly<{
    execution: Execution;
    person: string;
    fact: string;
    notes: readonly Note[];
  }>,
  context: Context,
): Decided {
  return newRun(
    {
      execution: input.execution,
      artifact: source.artifact,
      flowRun: source.flowRun,
      cause: {
        kind: "restart",
        executionRun: source.id,
        by: input.person,
        fact: input.fact,
      },
      notes: input.notes,
    },
    withTaker(context),
  );
}

/**
 * Ends the run: cancelled with why, or stopped for a person when a pull
 * request of the run already merged, since nothing reverts it.
 */
export function endRun(
  run: ExecutionRun,
  input: Readonly<{
    kind: CancelKind;
    reason: string;
    need?: Need | null;
  }>,
  ctx: Ctx,
): Decided {
  const merged = mergedServices(run);
  const stopped = merged.length > 0;
  const ended: ExecutionRun = {
    ...run,
    state: stopped ? "stopped" : "cancelled",
    waiting: null,
    ended: {
      kind: stopped ? "partial-merge" : input.kind,
      reason: input.reason,
      need: input.need ?? null,
    },
    endedAt: ctx.now,
  };
  return {
    run: ended,
    facts: [
      stopped
        ? runFact(
            ended,
            "execution-run.stopped",
            { id: ctx.take(), time: ctx.now },
            { kind: "partial-merge", reason: input.reason, merged },
          )
        : runFact(
            ended,
            "execution-run.cancelled",
            { id: ctx.take(), time: ctx.now },
            {
              kind: input.kind,
              reason: input.reason,
              need: input.need ?? null,
            },
          ),
    ],
    work: [],
  };
}

/** Stops the run for a person because a merge's outcome cannot be checked. */
export function stopUnknown(
  run: ExecutionRun,
  reason: string,
  ctx: Ctx,
): Decided {
  const ended: ExecutionRun = {
    ...run,
    state: "stopped",
    waiting: null,
    ended: { kind: "merge-unknown", reason, need: null },
    endedAt: ctx.now,
  };
  return {
    run: ended,
    facts: [
      runFact(
        ended,
        "execution-run.stopped",
        { id: ctx.take(), time: ctx.now },
        { kind: "merge-unknown", reason, merged: mergedServices(run) },
      ),
    ],
    work: [],
  };
}

/** What the use case checked right before a dispatch. */
export type DispatchChecks = Readonly<{
  approval: Approval;
  rollout?: RolloutIdentity | Readonly<{ refused: string }>;
  models: SessionModels | Readonly<{ problems: readonly string[] }> | null;
  /** The workspace's problems for this execution, checked at the run's start and the merge step's. */
  setup: readonly string[];
  /**
   * What a session step's `code.pullRequest` is composed from; without it
   * the work item carries none (specs/110-reopen-step).
   */
  pullRequest?: PullRequestContext;
  /**
   * Whether a reopening started the run's flow run, so its first session
   * step prepares the branch from scratch (specs/110-reopen-step).
   */
  reopened?: boolean;
}>;

/** Whether the setup must be checked before dispatching the run's current step. */
export const checksSetup = (run: ExecutionRun): boolean =>
  run.starts.length === 0 || currentStep(run)?.kind === "merge";

function newStart(
  run: ExecutionRun,
  step: Step,
  workItem: string | null,
  prepare: Prepare | null,
  now: string,
): StepStart {
  return {
    step: step.id,
    start: run.starts.length + 1,
    workItem,
    prepare,
    startedAt: now,
    endedAt: null,
    outcome: null,
    reason: null,
    need: null,
    files: [],
  };
}

/**
 * How a session step with nothing carried prepares the branch: a run
 * started again from scratch, or a run started by the end of a flow run a
 * reopening started (`reopened`), starts its first session step from the
 * base, discarding what the branch holds; every other start continues it.
 */
export const firstPrepare = (run: ExecutionRun, reopened = false): Prepare =>
  (run.cause.kind === "restart" || reopened) &&
  !run.starts.some((s) => s.workItem !== null)
    ? "from-scratch"
    : "continue";

/**
 * Dispatches the run's current step: a session step as one `session.run`
 * work item, the merge step by opening its state. Only approved versions
 * run: a refused approval, or a problem of the setup, ends the run instead.
 */
export function dispatch(
  run: ExecutionRun,
  checks: DispatchChecks,
  context: Context,
  causedBy: string | null,
): Decided {
  const ctx = withTaker(context);
  const step = currentStep(run);
  if (run.state !== "going" || step === undefined) return nothing(run);
  if (checksSetup(run) && checks.setup.length > 0)
    return endRun(run, { kind: "setup", reason: checks.setup.join("; ") }, ctx);
  if (isRefusedApproval(checks.approval))
    return endRun(
      run,
      { kind: "approval", reason: checks.approval.refused },
      ctx,
    );
  if (run.execution.rollout !== undefined) {
    if (checks.rollout === undefined || "refused" in checks.rollout)
      return endRun(
        run,
        {
          kind: "approval",
          reason:
            checks.rollout === undefined
              ? "the rollout approval was not checked"
              : checks.rollout.refused,
        },
        ctx,
      );
    if (
      run.rollout !== undefined &&
      !sameRolloutIdentity(run.rollout, checks.rollout)
    )
      return endRun(
        run,
        { kind: "approval", reason: "the approved rollout identity changed" },
        ctx,
      );
  }
  const versions: readonly ApprovedVersion[] = checks.approval.versions;
  if (step.kind === "merge") {
    const start = newStart(run, step, null, null, ctx.now);
    const next: ExecutionRun = {
      ...run,
      ...(checks.rollout !== undefined && !("refused" in checks.rollout)
        ? { rollout: checks.rollout }
        : {}),
      merge: {
        startedAt: ctx.now,
        reviewPausedAt: null,
        refusals: 0,
        observed: false,
        pulls: [],
      },
      carried: null,
      starts: [...run.starts, start],
    };
    return {
      run: next,
      facts: [
        runFact(
          next,
          "execution-step.started",
          { id: ctx.take(), time: ctx.now, causedBy },
          { step: step.id, start: start.start, workItem: null, prepare: null },
        ),
      ],
      work: [],
    };
  }
  if (checks.models === null || "problems" in checks.models)
    return endRun(
      run,
      {
        kind: "setup",
        reason:
          checks.models === null
            ? "models are missing"
            : checks.models.problems.join("; "),
      },
      ctx,
    );
  const workItem = ctx.take();
  const prepare: Prepare =
    run.carried?.prepare ?? firstPrepare(run, checks.reopened === true);
  const start = newStart(run, step, workItem, prepare, ctx.now);
  const next: ExecutionRun = {
    ...run,
    ...(checks.rollout !== undefined && !("refused" in checks.rollout)
      ? { rollout: checks.rollout }
      : {}),
    waiting: workItem,
    carried: null,
    starts: [...run.starts, start],
  };
  return {
    run: next,
    facts: [
      runFact(
        next,
        "execution-step.started",
        { id: ctx.take(), time: ctx.now, causedBy },
        { step: step.id, start: start.start, workItem, prepare },
      ),
    ],
    work: [
      sessionRunEvent(next, {
        step,
        models: checks.models,
        versions,
        carried: run.carried,
        prepare,
        workItem,
        time: ctx.now,
        causedBy,
        ...(checks.pullRequest === undefined
          ? {}
          : {
              pullRequest: pullRequestText({
                artifact: run.artifact,
                context: checks.pullRequest,
                prefixes: run.execution.pullRequest?.titlePrefixes ?? {},
                versions,
                executionRun: run.id,
                step: step.id,
                attempt: start.start,
              }),
            }),
      }),
    ],
  };
}

/** Records how the current step's start ended, with its fact. */
function recordEnd(
  run: ExecutionRun,
  index: number,
  outcome: StepOutcome,
  ctx: Ctx,
  causedBy: string | null,
  files: NonNullable<StepStart["files"]> = [],
): Decided {
  const start = run.starts[index] as StepStart;
  const ended: StepStart = {
    ...start,
    endedAt: ctx.now,
    outcome: outcome.outcome,
    reason: outcome.outcome === "done" ? null : outcome.reason,
    need: outcome.outcome === "needs" ? outcome.need : null,
    files,
  };
  const next: ExecutionRun = {
    ...run,
    starts: run.starts.map((s, i) => (i === index ? ended : s)),
  };
  return {
    run: next,
    facts: [
      runFact(
        next,
        "execution-step.ended",
        { id: ctx.take(), time: ctx.now, causedBy },
        {
          step: ended.step,
          start: ended.start,
          outcome: ended.outcome,
          reason: ended.reason,
          need: ended.need,
        },
      ),
    ],
    work: [],
  };
}

/**
 * Goes back to the step the failing step's `onFail` names, carrying what
 * failed, within that step's one limit; otherwise ends the run.
 */
export function sendBack(
  run: ExecutionRun,
  input: Readonly<{ reason: string; prepare: Prepare }>,
  ctx: Ctx,
): Decided {
  const from = currentStep(run);
  if (from === undefined) return nothing(run);
  if (from.onFail === null)
    return endRun(run, { kind: "failed", reason: input.reason }, ctx);
  const to = from.onFail.backTo;
  const max = run.execution.limits[to] ?? 0;
  const returns = (run.returns[to] ?? 0) + 1;
  if (returns > max)
    return endRun(
      run,
      {
        kind: "limit",
        reason: `the step ${to} reached its limit of ${max} returns; the last failure: ${input.reason}`,
      },
      ctx,
    );
  const index = run.execution.steps.findIndex((s) => s.id === to);
  const next: ExecutionRun = {
    ...run,
    step: index,
    waiting: null,
    merge: null,
    returns: { ...run.returns, [to]: returns },
    carried: {
      from: from.id,
      reason: input.reason,
      returns,
      max,
      prepare: input.prepare,
    },
  };
  return {
    run: next,
    facts: [
      runFact(
        next,
        "execution-step.sent-back",
        { id: ctx.take(), time: ctx.now },
        { from: from.id, to, reason: input.reason, returns, max },
      ),
    ],
    work: [],
  };
}

/** Finishes the run after its last step. */
export function finishRun(run: ExecutionRun, ctx: Ctx): Decided {
  if (
    run.execution.rollout !== undefined &&
    (run.rollout === undefined ||
      run.merge === null ||
      run.merge.pulls.length === 0 ||
      run.merge.pulls.some(
        (pull) =>
          pull.state !== "merged" ||
          pull.commit === null ||
          pull.checked?.head !== pull.head,
      ))
  )
    return stopUnknown(
      run,
      "the rollout has no checked merge for every pull request",
      ctx,
    );
  const next: ExecutionRun = {
    ...run,
    state: "finished",
    waiting: null,
    ended: { kind: "finished", reason: null, need: null },
    endedAt: ctx.now,
  };
  return {
    run: next,
    facts: [
      runFact(
        next,
        "execution-run.finished",
        { id: ctx.take(), time: ctx.now },
        { merged: mergedServices(run) },
      ),
      ...(run.execution.rollout !== undefined &&
      run.rollout !== undefined &&
      run.merge !== null
        ? [
            runFact(
              next,
              "launch.admission-requested",
              { id: ctx.take(), time: ctx.now },
              {
                approved: run.rollout,
                pulls: run.merge.pulls.map((pull) => ({
                  service: pull.service,
                  repository: pull.repository,
                  number: pull.number,
                  head: pull.head,
                  commit: pull.commit,
                })),
              },
            ),
          ]
        : []),
    ],
    work: [],
  };
}

/** Moves to the next step after a done, or finishes the run after the last. */
export function advance(run: ExecutionRun, ctx: Ctx): Decided {
  const next = run.step + 1;
  if (next >= run.execution.steps.length) return finishRun(run, ctx);
  return nothing({ ...run, step: next, waiting: null, merge: null });
}

/**
 * The end of a session step's work item. Only the step the run waits for
 * moves it; the end of an older start, or one after the run ended, is
 * recorded and starts nothing.
 */
export function sessionEnded(
  run: ExecutionRun,
  input: Readonly<{
    workItem: string;
    outcome: StepOutcome;
    fact: string;
    files?: NonNullable<StepStart["files"]>;
  }>,
  context: Context,
): Decided {
  const ctx = withTaker(context);
  const index = run.starts.findIndex((s) => s.workItem === input.workItem);
  if (index === -1 || (run.starts[index] as StepStart).outcome !== null)
    return nothing(run);
  const files =
    run.state === "going" && run.waiting === input.workItem
      ? (input.files ?? [])
      : [];
  const recorded = recordEnd(run, index, input.outcome, ctx, input.fact, files);
  if (run.state !== "going" || run.waiting !== input.workItem) return recorded;
  const waiting = { ...recorded.run, waiting: null };
  const outcome = input.outcome;
  return andThen({ ...recorded, run: waiting }, (r) => {
    if (outcome.outcome === "done") return advance(r, ctx);
    if (outcome.outcome === "needs")
      return endRun(
        r,
        { kind: "needs", reason: outcome.reason, need: outcome.need },
        ctx,
      );
    return sendBack(r, { reason: outcome.reason, prepare: "continue" }, ctx);
  });
}

/** Records the merge step's end, as done or failed. */
export function endMergeStep(
  run: ExecutionRun,
  outcome: StepOutcome,
  ctx: Ctx,
): Decided {
  const index = run.starts.findLastIndex(
    (s) => s.workItem === null && s.outcome === null,
  );
  return index === -1
    ? nothing(run)
    : recordEnd(run, index, outcome, ctx, null);
}
