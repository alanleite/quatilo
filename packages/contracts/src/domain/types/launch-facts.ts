import { z } from "zod";
import { capabilityRequests, capabilityResponses } from "../capabilities";
import { defineEventType } from "../define";
import {
  launchComparison,
  launchEffect,
  launchEffectOutcome,
  launchProgress,
  protectionReading,
} from "../managed-launch";

const name = z.string().min(1);
const timestamp = z.iso.datetime();
const identity = { launch: z.uuid(), policyVersion: name };
const nextAction = z.union([
  z.strictObject({ kind: z.enum(["request", "done", "hold"]) }),
  z.strictObject({ kind: z.literal("observe"), operationId: name }),
]);
const decision = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("action"), key: name, action: nextAction }),
  z.strictObject({
    kind: z.literal("metric"),
    stage: z.number().min(0).max(100),
  }),
  z.strictObject({
    kind: z.literal("hold"),
    reason: z.enum(["metric", "policy"]),
  }),
  z.strictObject({
    kind: z.literal("protect"),
    actions: z.array(z.strictObject({ key: name, action: nextAction })),
    needsPerson: z.boolean(),
  }),
  z.strictObject({ kind: z.literal("finished") }),
  z.strictObject({ kind: z.literal("rolled-back") }),
]);
const unavailable = z.strictObject({
  unavailable: z.enum([
    "missing",
    "invalid",
    "stale",
    "unknown",
    "failed",
    "timeout",
  ]),
});
const fact = <const T extends string>(type: T, shape: z.ZodRawShape) =>
  defineEventType({
    type,
    kind: "fact",
    owners: ["orchestrator"],
    envelope: { requires: ["artifact"], actorKinds: ["component"] },
    versions: [
      { version: 1, payload: z.strictObject({ ...identity, ...shape }) },
    ],
    converters: {},
  });
const managedFact = <const T extends string, P extends z.ZodObject>(
  type: T,
  payload: P,
) =>
  defineEventType({
    type,
    kind: "fact",
    owners: ["orchestrator"],
    envelope: { requires: ["artifact"], actorKinds: ["component"] },
    versions: [{ version: 1, payload }],
    converters: {},
  });
const effect = z.union([
  z.strictObject({
    capability: z.literal("deploy"),
    operation: z.literal("deploy"),
    data: capabilityRequests.deploy.deploy,
  }),
  z.strictObject({
    capability: z.literal("deploy"),
    operation: z.literal("rollback"),
    data: capabilityRequests.deploy.rollback,
  }),
  z.strictObject({
    capability: z.literal("flags"),
    operation: z.literal("set"),
    data: capabilityRequests.flags.set,
  }),
  z.strictObject({
    capability: z.literal("experiments"),
    operation: z.literal("configure"),
    data: capabilityRequests.experiments.configure,
  }),
  z.strictObject({
    capability: z.literal("alerts"),
    operation: z.literal("send"),
    data: capabilityRequests.alerts.send,
  }),
]);

export const launchFactTypes = [
  managedFact(
    "launch.comparison-recorded",
    z.strictObject({ launch: z.uuid(), comparison: launchComparison }),
  ),
  managedFact("launch.progress-changed", launchProgress),
  managedFact(
    "launch.protection-checked",
    z.strictObject({
      launch: z.uuid(),
      windowStart: timestamp,
      windowEnd: timestamp,
      readings: z.array(protectionReading),
      groupBreach: z.boolean(),
      serviceBreach: z.boolean(),
    }),
  ),
  managedFact(
    "launch.effect-recorded",
    z.strictObject({
      launch: z.uuid(),
      effect: launchEffect,
      operationId: name,
      outcome: launchEffectOutcome,
      reason: name.nullable(),
    }),
  ),
  managedFact(
    "launch.decision-answered",
    z.strictObject({
      launch: z.uuid(),
      request: z.uuid(),
      decision: z.uuid(),
      accepted: z.boolean(),
      reason: name.nullable(),
    }),
  ),
  fact("launch.started", {
    approvedVersion: name,
    policyFile: name,
    policy: z.strictObject({
      service: name,
      environment: name,
      version: name,
      previousVersion: name,
      flag: name,
      metric: name,
      alertId: name,
      alertMessage: name,
      stages: z.array(z.number().min(0).max(100)).min(1),
      threshold: z.number().finite(),
      maxAgeMs: z.number().int().nonnegative(),
      windowMs: z.number().int().positive(),
      experiment: z
        .strictObject({ name, variants: z.array(name).min(2) })
        .nullable(),
      irreversibleEffects: z.array(name),
      responsible: name,
    }),
  }),
  fact("launch.action-requested", {
    key: name,
    request: effect,
    experimentHistory: z
      .union([
        z.strictObject({ kind: z.literal("known"), unresolved: z.array(name) }),
        z.strictObject({ kind: z.literal("unknown") }),
      ])
      .optional(),
  }),
  fact("launch.action-observed", {
    key: name,
    operationId: name,
    outcome: z.enum(["confirmed", "failed", "unknown"]),
  }),
  fact("launch.observed", {
    key: name,
    operation: name,
    observation: z.discriminatedUnion("capability", [
      z.strictObject({
        capability: z.literal("deploy"),
        result: z.union([capabilityResponses.deploy, unavailable]),
      }),
      z.strictObject({
        capability: z.literal("flags"),
        result: z.union([capabilityResponses.flags, unavailable]),
      }),
      z.strictObject({
        capability: z.literal("experiments"),
        result: z.union([capabilityResponses.experiments, unavailable]),
      }),
      z.strictObject({
        capability: z.literal("metrics"),
        request: capabilityRequests.metrics.observe,
        result: z.union([capabilityResponses.metrics, unavailable]),
      }),
      z.strictObject({
        capability: z.literal("alerts"),
        result: z.union([capabilityResponses.alerts, unavailable]),
      }),
    ]),
  }),
  fact("launch.decision-made", {
    decision,
    inputs: z.array(z.uuid()),
    evaluatedAt: timestamp,
  }),
  fact("launch.person-requested", {
    key: name,
    reason: name,
    responsible: name,
  }),
  fact("launch.finished", {
    outcome: z.enum(["healthy", "rolled-back"]),
  }),
] as const;
