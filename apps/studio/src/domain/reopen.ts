// Reopening a finished step (docs/architecture/studio.md, "Reopening a
// step"; specs/110-reopen-step): whether a person may reopen a step of the
// artifact's newest flow run now and why not, read from the artifact, the
// roles the flow names under `reopen` and what the artifact's facts say of
// its executions. The decision itself is `reopenStep` in decisions.ts.
import type { Flow } from "./flow.ts";
import { type Artifact, type FlowRun, newestRun } from "./run.ts";

type Fact = Readonly<Record<string, unknown>>;

/** What the artifact's facts say of its executions. */
export type ExecutionHold = Readonly<{
  /** A pull request of the artifact merged: no step can be reopened. */
  frozen: boolean;
  /** Why an execution holds the artifact, or null when none does. */
  going: string | null;
}>;

const executionRunOf = (fact: Fact): unknown =>
  (fact.payload as { executionRun?: unknown } | null)?.executionRun;

/**
 * The execution hold from every fact of the artifact and the facts the
 * Orchestrator has not read yet: a merged pull request freezes it; an
 * execution run started and not finished, cancelled or resolved holds it,
 * a run stopped for a person included; and an unread fact that may start or
 * restart one holds it until the Orchestrator reads it.
 */
export function executionHold(
  facts: readonly Fact[],
  unread: readonly Fact[],
): ExecutionHold {
  const ended = new Set(
    facts
      .filter(
        (fact) =>
          fact.type === "execution-run.finished" ||
          fact.type === "execution-run.cancelled" ||
          fact.type === "execution-run.resolved",
      )
      .map(executionRunOf),
  );
  const running = facts.findLast(
    (fact) =>
      fact.type === "execution-run.started" && !ended.has(executionRunOf(fact)),
  );
  const stopped =
    running !== undefined &&
    facts.some(
      (fact) =>
        fact.type === "execution-run.stopped" &&
        executionRunOf(fact) === executionRunOf(running),
    );
  const waiting = unread.find(
    (fact) =>
      fact.type === "flow-run.finished" ||
      fact.type === "execution-run.restart-requested" ||
      fact.type === "execution-run.resolution-requested",
  );
  return {
    frozen: facts.some((fact) => fact.type === "pull-request.merged"),
    going:
      running !== undefined
        ? stopped
          ? `the execution run ${String(executionRunOf(running))} stopped for a person and holds the artifact; reopen a step after it is resolved`
          : `the execution run ${String(executionRunOf(running))} is running on the artifact; reopen a step when it ends`
        : waiting !== undefined
          ? "the Orchestrator has not yet read what may start an execution on the artifact; try again in a moment"
          : null,
  };
}

/**
 * The roles each flow of the workspace names under `reopen`, by flow id, as
 * the files hold them now. A flow that names none is left out, so nobody
 * may reopen its steps.
 */
export function reopenRolesOf(
  flows: readonly Flow[],
): ReadonlyMap<string, readonly string[]> {
  return new Map(
    flows.flatMap((flow): [string, readonly string[]][] =>
      flow.reopen === undefined ? [] : [[flow.id, flow.reopen.roles]],
    ),
  );
}

export type ReopenOption =
  | Readonly<{ canReopen: true }>
  | Readonly<{
      canReopen: false;
      reason: Readonly<{ code: ReopenRefusal; message: string }>;
    }>;

export type ReopenRefusal =
  | "workspace-invalid"
  | "artifact-archived"
  | "flow-run-not-newest"
  | "step-not-finished"
  | "artifact-frozen"
  | "execution-run-going"
  | "role-required";

/**
 * Whether `person`, holding `roles`, may reopen the step at `stepIndex` of
 * `run` now, checked in this order: the artifact is active, the run is its
 * newest, the step finished, no pull request of the artifact merged, no
 * execution holds it, and the person holds a role the flow names under
 * `reopen` in the workspace now.
 */
export function reopenOption(
  input: Readonly<{
    artifact: Artifact;
    run: FlowRun;
    stepIndex: number;
    person: string;
    roles: readonly string[];
    reopenRoles: readonly string[] | undefined;
    hold: ExecutionHold;
  }>,
): ReopenOption {
  const no = (code: ReopenRefusal, message: string): ReopenOption => ({
    canReopen: false,
    reason: { code, message },
  });
  const { artifact, run } = input;
  if (artifact.archivedAt !== null)
    return no("artifact-archived", "the artifact is archived");
  const newest = newestRun(artifact);
  if (newest?.id !== run.id)
    return no(
      "flow-run-not-newest",
      run.state === "superseded"
        ? "the flow run was superseded by a reopening; only the artifact's newest flow run can be reopened"
        : "only the artifact's newest flow run can be reopened",
    );
  if (run.steps[input.stepIndex]?.state !== "finished")
    return no("step-not-finished", "only a finished step can be reopened");
  if (input.hold.frozen)
    return no(
      "artifact-frozen",
      "a pull request of the artifact merged, so the artifact is frozen; a further change is a new artifact",
    );
  if (input.hold.going !== null)
    return no("execution-run-going", input.hold.going);
  if (input.reopenRoles === undefined || input.reopenRoles.length === 0)
    return no(
      "role-required",
      `the flow ${run.flow.id} names no roles under reopen, so nobody may reopen its steps`,
    );
  if (!input.roles.some((role) => input.reopenRoles?.includes(role)))
    return no(
      "role-required",
      `${input.person} holds none of the roles the flow ${run.flow.id} names under reopen: ${input.reopenRoles.join(", ")}`,
    );
  return { canReopen: true };
}

/** Ids a reopening of `run` takes beyond a decision's usual ones: one per copied comment and reaction, and one per lost approval. */
export const reopenIds = (run: FlowRun): number =>
  run.comments.length + run.reactions.length + run.steps.length;
