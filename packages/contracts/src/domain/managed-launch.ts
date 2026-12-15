import { z } from "zod";

const name = z.string().min(1);
const timestamp = z.iso.datetime();
const direction = z.enum(["higher", "lower"]);

export const launchGuardrail = z.strictObject({
  metric: name,
  minimumSample: z.number().int().nonnegative(),
  anomalyRules: z
    .array(name)
    .refine((items) => new Set(items).size === items.length),
  worseWhen: direction,
  limit: z.number().finite(),
});

export const launchChoice = z.enum([
  "recheck",
  "disable",
  "service-reversal",
  "promote",
]);
export const launchStage = z.enum([
  "queued",
  "starting",
  "observing",
  "held",
  "awaiting-comparison",
  "promoting",
  "promoted",
  "protecting",
  "protected",
]);
export const launchEffect = z.enum([
  "configure",
  "target",
  "promote",
  "disable",
  "end",
  "alert",
]);

const comparisonIdentity = {
  experiment: name,
  metric: name,
  windowStart: timestamp,
  windowEnd: timestamp,
  criteria: name,
};
const productReading = z.strictObject({
  variant: name,
  value: z.number().finite(),
  sampleCount: z.number().int().nonnegative(),
});
export const launchComparison = z.discriminatedUnion("status", [
  z.strictObject({
    ...comparisonIdentity,
    status: z.literal("ready"),
    groups: z.tuple([productReading, productReading]),
    difference: z.number().finite(),
    observedAt: timestamp,
  }),
  z.strictObject({
    ...comparisonIdentity,
    status: z.literal("unavailable"),
    reason: z.enum(["unavailable", "invalid", "stale"]),
  }),
]);
export const launchEffectOutcome = z.enum([
  "requested",
  "confirmed",
  "unknown",
  "failed",
]);

export const launchPending = z.strictObject({
  id: z.uuid(),
  kind: z.enum([
    "configuration",
    "evidence",
    "comparison",
    "effect",
    "service",
    "service-handoff",
  ]),
  reason: name,
  actions: z.array(launchChoice),
});

export const launchProgress = z.strictObject({
  launch: z.uuid(),
  execution: name,
  stage: launchStage,
  area: name.nullable(),
  service: name.nullable(),
  environment: name.nullable(),
  reason: name.nullable(),
  exposedAt: timestamp.nullable(),
  nextCheckAt: timestamp.nullable(),
  windowEnd: timestamp.nullable(),
  pending: launchPending.nullable(),
});

export const protectionReading = z.strictObject({
  metric: name,
  variant: name.nullable(),
  minimumSample: z.number().int().nonnegative(),
  anomalyRules: z.array(name),
  worseWhen: direction,
  limit: z.number().finite(),
  value: z.number().finite().nullable(),
  sampleCount: z.number().int().nonnegative().nullable(),
  observedAt: timestamp.nullable(),
  problem: name.nullable(),
});

export type LaunchGuardrail = z.infer<typeof launchGuardrail>;
export type LaunchChoice = z.infer<typeof launchChoice>;
export type LaunchComparison = z.infer<typeof launchComparison>;
export type LaunchProgress = z.infer<typeof launchProgress>;
export type LaunchEffect = z.infer<typeof launchEffect>;
export type LaunchEffectOutcome = z.infer<typeof launchEffectOutcome>;
export type ProtectionReading = z.infer<typeof protectionReading>;
