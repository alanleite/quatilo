// The `session.run` work item a session step asks for, and the fixed
// instructions the Orchestrator writes (specs/016-orchestrator/contracts/
// session.md). The code host's token is never part of it.
import type { PullRequestText, SessionModels } from "@quatilo/contracts";
import type { ApprovedVersion } from "./approval.ts";
import { type Event, eventOf } from "./facts.ts";
import { outcomeFile } from "./outcome.ts";
import type { Carried, ExecutionRun, Prepare } from "./run.ts";
import type { SessionStep } from "./workspace.ts";

export function instructionsFor(run: ExecutionRun, step: SessionStep): string {
  return [
    `Run the skill ${step.skill} for the step ${step.id} of the execution "${run.execution.name}" on this artifact.`,
    "The request is in /run/input/input.json, the approved versions are under /run/versions/, and earlier execution files, when present, are under /run/versions/execution/<step>/<start>/.",
    "The repositories the Runner prepared for this step are listed in /run/input/repositories.json, each in its folder under /run/repos/; work only by editing their files, never with Git.",
    `When you end, write /run/output/files/${outcomeFile} with one of:`,
    '{"outcome": "done"};',
    '{"outcome": "failed", "reason": "<what did not reach its result, and why>"};',
    '{"outcome": "needs", "need": "decision" | "input" | "plan-change", "reason": "<what you need>"}.',
  ].join("\n");
}

/** The step's input: what the session reads in /run/input/input.json. */
export const inputFor = (
  run: ExecutionRun,
  step: SessionStep,
  carried: Carried | null,
) => ({
  execution: {
    id: run.execution.id,
    name: run.execution.name,
    run: run.id,
  },
  step: step.id,
  artifact: run.artifact,
  branch: run.branch,
  sentBack:
    carried === null
      ? null
      : {
          from: carried.from,
          reason: carried.reason,
          returns: carried.returns,
          max: carried.max,
        },
  notes: run.notes.map((n) => ({ by: n.by, note: n.text })),
});

export function sessionRunEvent(
  run: ExecutionRun,
  input: Readonly<{
    step: SessionStep;
    models: SessionModels;
    versions: readonly ApprovedVersion[];
    carried: Carried | null;
    prepare: Prepare;
    workItem: string;
    time: string;
    causedBy: string | null;
    /** The title, links and footer of the pull requests it ensures. */
    pullRequest?: PullRequestText;
  }>,
): Event {
  const files = run.starts.flatMap((start) =>
    (start.files ?? []).map((f) => ({
      path: `${start.step}/${start.start}/${f.path}`,
      hash: f.hash,
    })),
  );
  return eventOf(run, {
    id: input.workItem,
    type: "session.run",
    time: input.time,
    causedBy: input.causedBy,
    payload: {
      session: {
        instructions: instructionsFor(run, input.step),
        skill: input.step.skill,
        ...input.models,
        contextLimit: input.step.contextLimit,
        timeoutSeconds: input.step.timeoutSeconds,
        ...(input.step.preview === undefined
          ? {}
          : { preview: input.step.preview }),
      },
      versions: [
        ...input.versions.map((v) => ({
          name: v.name,
          version: v.version,
          files: v.files.map((f) => ({ path: f.path, hash: f.hash })),
        })),
        ...(files.length === 0
          ? []
          : [{ name: "execution", version: 1, files }]),
      ],
      input: inputFor(run, input.step, input.carried),
      code: {
        branch: run.branch,
        prepare: input.prepare,
        ...(input.pullRequest === undefined
          ? {}
          : { pullRequest: input.pullRequest }),
      },
    },
  });
}
