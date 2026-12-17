import { z } from "zod";
import { defineEventType } from "../define";
import { contentHashPattern, safeNamePattern } from "../runner/step-request";

/**
 * The Orchestrator's facts (docs/architecture/orchestrator.md, "Facts";
 * specs/016-orchestrator/contracts/facts.md). Each is owned by the
 * Orchestrator, version 1, recorded by it as a component, and names the
 * artifact, the flow run whose finish started the artifact's first execution
 * run, and the execution run.
 */
const id = z.string().regex(safeNamePattern);
const executionRun = z.uuid();
const reason = z.string().min(1);
const count = z.number().int().nonnegative();
const positive = z.number().int().positive();
const need = z.enum(["decision", "input", "plan-change"]);
const prepare = z.enum(["continue", "update", "from-scratch"]);
const pull = {
  service: id,
  repository: z.string().min(1),
  number: positive,
  url: z.string().min(1),
};
const login = z.string().min(1).nullable();
const endedAt = z.iso.datetime().nullable();

const orchestratorFact = <const T extends string, S extends z.ZodRawShape>(
  type: T,
  payload: S,
) =>
  defineEventType({
    type,
    kind: "fact",
    owners: ["orchestrator"],
    envelope: {
      requires: ["artifact", "flowRun"],
      actorKinds: ["component"],
    },
    versions: [
      {
        version: 1,
        payload: z.strictObject({ executionRun, ...payload }),
      },
    ],
    converters: {},
  });

export const orchestratorFactTypes = [
  orchestratorFact("execution-run.started", {
    execution: z.strictObject({
      id,
      name: z.string().min(1),
      version: positive,
    }),
    branch: z.string().min(1),
    cause: z.union([
      z.strictObject({ kind: z.literal("listener"), listener: id }),
      /** A person's request to run an execution run again: the run it names and who asked. */
      z.strictObject({
        kind: z.literal("restart"),
        executionRun,
        by: z.string().min(1),
      }),
    ]),
  }),
  orchestratorFact("execution-step.started", {
    step: id,
    start: positive,
    workItem: z.uuid().nullable(),
    prepare: prepare.nullable(),
  }),
  orchestratorFact("execution-step.ended", {
    step: id,
    start: positive,
    outcome: z.enum(["done", "failed", "needs"]),
    reason: reason.nullable(),
    need: need.nullable(),
  }),
  orchestratorFact("execution-step.sent-back", {
    from: id,
    to: id,
    reason,
    returns: count,
    max: positive,
  }),
  orchestratorFact("execution-review.wait-changed", {
    waiting: z.boolean(),
  }),
  orchestratorFact("pull-request.branch-updated", pull),
  /**
   * A pull request merged. `outside` is present when a person merged it on
   * the code host, which the Orchestrator saw while following it: who
   * merged it, by their login on the code host, and when, each null when
   * the code host does not say (specs/112-merged-outside).
   */
  orchestratorFact("pull-request.merged", {
    ...pull,
    commit: z.string().min(1),
    outside: z.strictObject({ by: login, at: endedAt }).optional(),
  }),
  /**
   * A person closed a pull request without merging it on the code host,
   * which the Orchestrator saw while following it: who and when, each null
   * when the code host does not say (specs/112-merged-outside).
   */
  orchestratorFact("pull-request.closed-outside", {
    ...pull,
    by: login,
    at: endedAt,
  }),
  /**
   * The Orchestrator closed an open pull request of the artifact's branch,
   * with a comment, because a person reopened a step; `causedBy` names the
   * `step.reopened` fact, and `executionRun` the artifact's latest
   * execution run. `branchDeleted` says whether it also deleted the
   * branch on the code host (specs/110-reopen-step).
   */
  orchestratorFact("pull-request.closed", {
    ...pull,
    branchDeleted: z.boolean(),
  }),
  orchestratorFact("execution-run.cancelled", {
    kind: z.enum([
      "failed",
      "needs",
      "limit",
      "approval",
      "nothing-to-merge",
      "merge-timeout",
      "merge-refused",
      "setup",
    ]),
    reason,
    need: need.nullable(),
  }),
  orchestratorFact("execution-run.stopped", {
    kind: z.enum(["partial-merge", "merge-unknown"]),
    reason,
    merged: z.array(id),
  }),
  orchestratorFact("execution-run.resolved", { request: z.uuid() }),
  defineEventType({
    type: "execution-run.resolution-rejected",
    kind: "fact",
    owners: ["orchestrator"],
    envelope: { requires: ["artifact"], actorKinds: ["component"] },
    versions: [
      {
        version: 1,
        payload: z.strictObject({ executionRun, request: z.uuid(), reason }),
      },
    ],
    converters: {},
  }),
  orchestratorFact("execution-rollout.wait-changed", {
    pending: z
      .strictObject({
        kind: z.enum(["resource-check", "external-merge"]),
        reason,
      })
      .nullable(),
  }),
  orchestratorFact("execution-run.finished", { merged: z.array(id) }),
  orchestratorFact("launch.admission-requested", {
    approved: z.strictObject({
      flowRun: z.string().min(1),
      flow: id,
      step: id,
      version: positive,
      specHash: z.string().regex(contentHashPattern),
      rolloutHash: z.string().regex(contentHashPattern),
    }),
    pulls: z
      .array(
        z.strictObject({
          service: id,
          repository: z.string().min(1),
          number: positive,
          head: z.string().min(1),
          commit: z.string().min(1),
        }),
      )
      .min(1),
  }),
] as const;
