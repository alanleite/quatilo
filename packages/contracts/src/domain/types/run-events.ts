import { z } from "zod";
import { defineEventType } from "../define";
import { contentHashPattern, safeNamePattern } from "../runner/step-request";
import {
  commitPattern,
  fallbackReasons,
  runDiagnostics,
  runOutcomes,
  stepResultObject,
} from "../runner/step-result";

/**
 * The Runner's facts about a run of a work item: one type per run event, with
 * the same details as the event's standard output line, and
 * `run.attempt-ended`, written in the transaction that ends an attempt
 * (specs/005-runner-postgres/data-model.md, Runner facts). Each cites the
 * work item as `causedBy` and its flow run.
 */
const count = z.number().int().nonnegative();

/**
 * The Runner that held an attempt (spec 006, FR-008): its name, a lowercase
 * DNS label, and the instance of the process, new at each start.
 */
const runnerIdentity = z.strictObject({
  name: z.string().regex(/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/),
  instance: z.string().min(1),
});
/** A model and its thinking, null when it runs with none. */
const modelRan = z.strictObject({
  model: z.string().min(1),
  thinking: z.string().min(1).nullable(),
});
const run = { runId: z.string().min(1), attempt: z.number().int().positive() };

const runFact = <const T extends string>(
  type: T,
  details: z.ZodRawShape = {},
) =>
  defineEventType({
    type,
    kind: "fact",
    owners: ["runner"],
    envelope: {
      requires: ["flowRun", "causedBy"],
      actorKinds: ["component"],
    },
    versions: [{ version: 1, payload: z.strictObject({ ...run, ...details }) }],
    converters: {},
  });

export const runEventTypes = [
  runFact("run.validated"),
  runFact("run.refused", { problems: z.array(z.string()) }),
  runFact("run.waiting-for-place"),
  runFact("run.place-taken", { place: count }),
  runFact("run.prepared", { files: count }),
  runFact("run.container-started", { container: z.string().min(1) }),
  runFact("run.instructions-sent", {
    sessionId: z.string().min(1),
    messageId: z.string().min(1),
    sends: count,
  }),
  runFact("run.permission-refused", {
    kind: z.enum(["permission", "question"]),
    sessionId: z.string().min(1),
    requestId: z.string().min(1),
    refused: z.boolean(),
  }),
  runFact("run.stopping", {
    reason: z.enum([
      "timeout",
      "cancelled",
      "session-error",
      "lease-lost",
      "provider-failed",
    ]),
  }),
  runFact("run.model-fallback", {
    from: modelRan,
    to: modelRan,
    reason: z.enum(fallbackReasons),
    error: z.strictObject({
      type: z.string().min(1),
      status: z.number().int().min(100).max(599).nullable(),
      message: z.string().max(300),
    }),
  }),
  runFact("run.evidence-stored", {
    evidence: z.string().regex(contentHashPattern).nullable(),
    sessions: count,
    unreadable: count,
  }),
  runFact("run.container-removed", {
    container: z.string().min(1),
    gone: z.boolean(),
  }),
  runFact("run.output-collected", { files: count }),
  runFact("run.repositories-prepared", {
    repositories: count,
    conflicted: count,
  }),
  runFact("run.repository-pushed", {
    service: z.string().regex(safeNamePattern),
    branch: z.string().min(1),
    commit: z.string().regex(commitPattern),
  }),
  runFact("run.repository-failed", {
    service: z.string().regex(safeNamePattern),
    phase: z.enum(["prepare", "commit", "push", "pull-request"]),
    reason: z.string().min(1),
  }),
  runFact("run.pull-request-ready", {
    service: z.string().regex(safeNamePattern),
    number: z.number().int().positive(),
    url: z.string().min(1),
    opened: z.boolean(),
  }),
  runFact("run.folder-left", { folder: z.string().min(1) }),
  runFact("run.finished", {
    outcome: z.enum(runOutcomes),
    diagnostic: z.enum(runDiagnostics).nullable(),
  }),
  runFact("run.attempt-ended", {
    ending: z.enum(["result", "lease-expired"]),
    result: stepResultObject.nullable(),
    item: z.enum(["waiting", "completed", "given-up"]),
    holder: runnerIdentity.optional(),
    attempts: z
      .array(
        z.strictObject({
          attempt: z.number().int().positive(),
          ending: z.enum(["completed", "failed", "lease-expired"]),
          diagnostic: z.enum(runDiagnostics).nullable(),
          holder: runnerIdentity.optional(),
        }),
      )
      .nullable(),
  }),
] as const;
