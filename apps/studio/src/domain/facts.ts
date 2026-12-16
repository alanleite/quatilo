// Studio's facts in the written form (docs/architecture/studio.md, "Facts
// Studio writes"; specs/007-studio/research.md R5). The contract validates
// them again when they are written.
import type { Json } from "./catalog.ts";
import type { ReactionKind } from "./rule.ts";
import { artifactVersion, type FlowRun, type Snapshot } from "./run.ts";

export type Actor = Readonly<{ kind: "person" | "component"; id: string }>;

export const studioActor: Actor = { kind: "component", id: "studio" };
export const personActor = (person: string): Actor => ({
  kind: "person",
  id: person,
});

type Envelope = Readonly<{
  id: string;
  time: string;
  actor: Actor;
  run: FlowRun;
}>;

const fact = (
  type: string,
  env: Envelope,
  payload: Readonly<Record<string, Json>>,
  version?: Readonly<{ stepIndex: number; number: number }>,
): Readonly<Record<string, unknown>> => ({
  id: env.id,
  type,
  version: 1,
  time: env.time,
  producer: "studio",
  actor: env.actor,
  artifact: env.run.artifact,
  ...(version === undefined
    ? {}
    : {
        artifactVersion: artifactVersion(
          env.run,
          version.stepIndex,
          version.number,
        ),
      }),
  flowRun: env.run.id,
  payload,
});

const stepId = (run: FlowRun, stepIndex: number): string =>
  run.flow.steps[stepIndex]?.id ?? "";

export const flowRunStarted = (env: Envelope) =>
  fact("flow-run.started", env, {
    flow: {
      id: env.run.flow.id,
      name: env.run.flow.name,
      version: env.run.flow.version,
    },
  });

export const versionRecorded = (
  env: Envelope,
  input: Readonly<{
    stepIndex: number;
    number: number;
    round: string | null;
    fields: number;
    files: number;
  }>,
) =>
  fact(
    "version.recorded",
    env,
    {
      step: stepId(env.run, input.stepIndex),
      number: input.number,
      round: input.round,
      fields: input.fields,
      files: input.files,
    },
    input,
  );

export const reacted = (
  env: Envelope,
  input: Readonly<{
    kind: ReactionKind;
    stepIndex: number;
    number: number;
    roles: readonly string[];
    counts: boolean;
    snapshot: Snapshot;
    selectionRevision: number;
    selectionHashes: readonly string[];
  }>,
) =>
  fact(
    input.kind === "approve"
      ? "version.approved"
      : "version.revision-requested",
    env,
    {
      step: stepId(env.run, input.stepIndex),
      number: input.number,
      roles: [...input.roles],
      counts: input.counts,
      snapshot: input.snapshot,
      selection: {
        revision: input.selectionRevision,
        hashes: [...input.selectionHashes],
      },
    },
    input,
  );

export const roundFailed = (
  env: Envelope,
  input: Readonly<{
    stepIndex: number;
    round: string;
    attempts: number;
    problems: readonly string[];
  }>,
) =>
  fact("round.failed", env, {
    step: stepId(env.run, input.stepIndex),
    round: input.round,
    attempts: input.attempts,
    problems: [...input.problems],
  });

/** A step finished; `files` are the finished version's, for the Orchestrator. */
export const stepFinished = (
  env: Envelope,
  input: Readonly<{
    stepIndex: number;
    number: number;
    files: readonly Readonly<{ path: string; hash: string }>[];
    selection: Readonly<{
      revision: number;
      files: readonly Readonly<{ path: string; hash: string }>[];
    }>;
  }>,
) =>
  fact(
    "step.finished",
    env,
    {
      step: stepId(env.run, input.stepIndex),
      number: input.number,
      files: input.files.map((f) => ({ path: f.path, hash: f.hash })),
      selection: input.selection,
      ...(env.run.flow.steps[input.stepIndex]?.rollout === true
        ? { rollout: true }
        : {}),
    },
    input,
  );

/** The artifact's tags changed as its flow declares, at the run's start (`stepIndex` null) or when a step finished. */
export const tagsChanged = (
  env: Envelope,
  input: Readonly<{
    stepIndex: number | null;
    added: readonly string[];
    removed: readonly string[];
    tags: readonly string[];
  }>,
) =>
  fact("artifact.tags-changed", env, {
    flow: env.run.flow.id,
    ...(input.stepIndex === null
      ? {}
      : { step: stepId(env.run, input.stepIndex) }),
    added: [...input.added],
    removed: [...input.removed],
    tags: [...input.tags],
  });

/** The last step finished; `title` is the artifact's title then, which the Orchestrator names pull requests by. */
export const flowRunFinished = (env: Envelope, title: string | null) =>
  fact("flow-run.finished", env, { flow: env.run.flow.id, title });

/** A person reopened a finished step of the run, which a new run supersedes (specs/110-reopen-step). */
export const stepReopened = (
  env: Envelope,
  input: Readonly<{
    stepIndex: number;
    number: number;
    reason: string;
    roles: readonly string[];
    newFlowRun: string;
  }>,
) =>
  fact(
    "step.reopened",
    env,
    {
      step: stepId(env.run, input.stepIndex),
      number: input.number,
      reason: input.reason,
      roles: [...input.roles],
      newFlowRun: input.newFlowRun,
    },
    input,
  );

/** A reopening took the approval of a finished step's version away. */
export const approvalLost = (
  env: Envelope,
  input: Readonly<{
    stepIndex: number;
    number: number;
    reopenedStep: number;
    approvals: readonly Readonly<{
      person: string;
      roles: readonly string[];
    }>[];
  }>,
) =>
  fact(
    "version.approval-lost",
    env,
    {
      step: stepId(env.run, input.stepIndex),
      number: input.number,
      reopenedStep: stepId(env.run, input.reopenedStep),
      approvals: input.approvals.map((a) => ({
        person: a.person,
        roles: [...a.roles],
      })),
    },
    input,
  );
