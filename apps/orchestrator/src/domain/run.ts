// The execution run, the aggregate every decision takes and returns
// (specs/016-orchestrator/data-model.md).
import type { MergeMethod } from "@quatilo/contracts";
import type { Need } from "./outcome.ts";
import type { RolloutIdentity } from "./approval.ts";
import type { Execution, Step } from "./workspace.ts";

export type RunState = "going" | "finished" | "cancelled" | "stopped";

export type Prepare = "continue" | "update" | "from-scratch";

export type CancelKind =
  | "failed"
  | "needs"
  | "limit"
  | "approval"
  | "nothing-to-merge"
  | "merge-timeout"
  | "merge-refused"
  | "setup";

export type RolloutStopKind = "resource-check" | "external-merge";
export type StopKind = "partial-merge" | "merge-unknown" | RolloutStopKind;

export type StepStart = Readonly<{
  step: string;
  /** Its ordinal among the run's step starts, from 1. */
  start: number;
  workItem: string | null;
  prepare: Prepare | null;
  startedAt: string;
  endedAt: string | null;
  outcome: "done" | "failed" | "needs" | null;
  reason: string | null;
  need: Need | null;
  files?: readonly Readonly<{ path: string; hash: string; size: number }>[];
}>;

export type MergePolicy = Readonly<{ method: MergeMethod; base: string }>;

export type Pull = Readonly<{
  service: string;
  repository: string;
  number: number;
  url: string;
  /** The head last observed. */
  head: string;
  /** The head an update of the branch was asked at, so it is asked once per head. */
  updateAskedAt: string | null;
  state: "open" | "merging" | "merged";
  commit: string | null;
  policy?: MergePolicy;
  checked?: Readonly<{
    attempt: string;
    head: string;
    generation: string;
    observed: readonly Readonly<{
      capability: "flags" | "metrics";
      data: unknown;
    }>[];
  }>;
}>;

export const waitingForRolloutCheck = (run: ExecutionRun): boolean =>
  run.state === "stopped" && run.ended?.kind === "resource-check";

export type MergeState = Readonly<{
  startedAt: string;
  reviewPausedAt: string | null;
  refusals: number;
  /** Whether the step found its pull requests; they are fixed from then on. */
  observed: boolean;
  /** In the order of the services' dependencies. */
  pulls: readonly Pull[];
}>;

/** What failed and is carried into the next dispatch, after a return. */
export type Carried = Readonly<{
  from: string;
  reason: string;
  returns: number;
  max: number;
  prepare: Prepare;
}>;

export type Ended = Readonly<{
  kind: CancelKind | StopKind | "finished";
  reason: string | null;
  need: Need | null;
}>;

/** What started the run: a listener's fact, or a person's request to run an earlier run again. */
export type Cause =
  | Readonly<{ kind: "listener"; listener: string; fact: string }>
  | Readonly<{
      kind: "restart";
      /** The execution run the request named, which stays as it was. */
      executionRun: string;
      by: string;
      fact: string;
    }>;

/** A note a person wrote when asking to run the execution again. */
export type Note = Readonly<{ by: string; text: string }>;

export type ExecutionRun = Readonly<{
  id: string;
  artifact: string;
  /** The flow run named in the envelope of the run's facts and work. */
  flowRun: string;
  execution: Execution;
  rollout?: RolloutIdentity;
  cause: Cause;
  /**
   * The notes of every request to run the execution again on the artifact,
   * in order, which each session step receives; empty for a run a listener
   * started.
   */
  notes: readonly Note[];
  branch: string;
  state: RunState;
  /** The index of the current step. */
  step: number;
  /** The current session step's work item, while it waits for its end. */
  waiting: string | null;
  /** The merge step's state, while it is the current step. */
  merge: MergeState | null;
  returns: Readonly<Record<string, number>>;
  carried: Carried | null;
  starts: readonly StepStart[];
  ended: Ended | null;
  startedAt: string;
  endedAt: string | null;
  /** Moves at every save, so a decision taken on an older read is refused. */
  revision: number;
}>;

export const branchPrefix = "quatilo/";

export const branchOf = (artifact: string): string =>
  `${branchPrefix}${artifact}`;

export const currentStep = (run: ExecutionRun): Step | undefined =>
  run.execution.steps[run.step];

/** Whether the run waits for its current step to be dispatched. */
export function needsDispatch(run: ExecutionRun): boolean {
  if (run.state !== "going") return false;
  const step = currentStep(run);
  if (step === undefined) return false;
  return step.kind === "session" ? run.waiting === null : run.merge === null;
}

/** The services whose pull request merged in this run, in order. */
export const mergedServices = (run: ExecutionRun): readonly string[] =>
  (run.merge?.pulls ?? [])
    .filter((p) => p.state === "merged")
    .map((p) => p.service);

/** Whether a run holds its artifact: going, or stopped for a person. */
export const holdsArtifact = (run: ExecutionRun): boolean =>
  run.state === "going" || run.state === "stopped";
