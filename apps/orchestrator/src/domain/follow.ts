// Following the pull requests an execution run opened until they merge or
// close, also outside the Orchestrator (docs/architecture/orchestrator.md,
// "Merge"; specs/112-merged-outside): which ones it follows, and the fact a
// merge or a close seen on the code host makes.
import { type Event, runFact } from "./facts.ts";
import {
  currentStep,
  type ExecutionRun,
  waitingForRolloutCheck,
} from "./run.ts";

/** A pull request the Orchestrator follows, keyed by its artifact, service and number. */
export type FollowedPull = Readonly<{
  artifact: string;
  service: string;
  number: number;
  url: string;
  /** The execution run whose work item last reported it. */
  executionRun: string;
  /** The order of that report in the fact log. */
  since: number;
}>;

export type FollowedKey = Pick<FollowedPull, "artifact" | "service" | "number">;

/** What the code host shows of a pull request's end: who and when, each null when it does not say. */
export type PullState =
  | Readonly<{ state: "open" }>
  | Readonly<{
      state: "merged";
      commit: string;
      by: string | null;
      at: string | null;
    }>
  | Readonly<{ state: "closed"; by: string | null; at: string | null }>;

/** The facts that end the follow of a pull request, whoever recorded them. */
export const endingFacts: ReadonlySet<string> = new Set([
  "pull-request.merged",
  "pull-request.closed",
  "pull-request.closed-outside",
]);

/** Whether a fact recorded the pull request's merge or close after it was last reported. */
export const endedSince = (
  pull: FollowedPull,
  facts: readonly Readonly<{
    type: string;
    order: number;
    payload: Readonly<Record<string, unknown>>;
  }>[],
): boolean =>
  facts.some(
    (fact) =>
      endingFacts.has(fact.type) &&
      fact.order > pull.since &&
      fact.payload.service === pull.service &&
      fact.payload.number === pull.number,
  );

/** Whether the run's pull requests are its own now: it is going, or in its merge step. */
export const ownsItsPulls = (run: ExecutionRun): boolean =>
  run.state === "going" ||
  (waitingForRolloutCheck(run) && currentStep(run)?.kind === "merge");

/**
 * The fact a pull request's end on the code host makes: `pull-request.merged`
 * with `outside`, or `pull-request.closed-outside`; none while it is open
 * or while its run owns it.
 */
export function pullEnded(
  run: ExecutionRun,
  pull: FollowedPull,
  repository: string,
  seen: PullState,
  at: Readonly<{ id: string; time: string }>,
): Event | null {
  if (
    seen.state === "open" ||
    ownsItsPulls(run) ||
    run.id !== pull.executionRun
  )
    return null;
  const identity = {
    service: pull.service,
    repository,
    number: pull.number,
    url: pull.url,
  };
  return seen.state === "merged"
    ? runFact(run, "pull-request.merged", at, {
        ...identity,
        commit: seen.commit,
        outside: { by: seen.by, at: seen.at },
      })
    : runFact(run, "pull-request.closed-outside", at, {
        ...identity,
        by: seen.by,
        at: seen.at,
      });
}
