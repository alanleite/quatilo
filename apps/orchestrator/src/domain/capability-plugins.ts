import {
  type Capability,
  capability,
  capabilityResponses,
  experimentResults,
  providerEnvelope,
} from "@quatilo/contracts";
import { z } from "zod";
import type { ExperimentHistory } from "./experiment-guard.ts";

const reserved =
  /^(DATABASE_URL|PATH|HOME|TMPDIR|SHELL|NODE_.*|BUN_.*|LD_.*|DYLD_.*|QUATILO_GITHUB_.*)$/;
const variable = z
  .string()
  .regex(/^[A-Z_][A-Z0-9_]*$/)
  .refine((value) => !reserved.test(value));
const packageName = z
  .string()
  .regex(/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/);
const declaration = z.strictObject({
  capability,
  package: packageName,
  version: z.literal(1),
  variables: z
    .array(variable)
    .refine((items) => new Set(items).size === items.length),
  timeoutMs: z.number().int().min(1).max(60000),
});

export const pluginRegistry = z
  .strictObject({ version: z.literal(1), plugins: z.array(declaration) })
  .refine(
    (registry) =>
      new Set(registry.plugins.map((entry) => entry.capability)).size ===
      registry.plugins.length,
  );

export type PluginDeclaration = z.infer<typeof declaration>;
export type PluginRegistry = z.infer<typeof pluginRegistry>;
export type PluginResult =
  | Readonly<{ kind: "ok"; data: unknown }>
  | Readonly<{
      kind: "hold" | "refuse";
      reason:
        | "invalid-request"
        | "not-configured"
        | "timeout"
        | "invalid-response"
        | "failed"
        | "unknown"
        | "stale";
      effectMayHaveHappened: boolean;
    }>;

export type PluginInvocation = Readonly<{
  capability: Capability;
  operation: string;
  data: unknown;
  now: string;
  maxAgeMs: number;
  experimentHistory?: ExperimentHistory;
}>;

export function pluginFailure(
  reason: Exclude<PluginResult, { kind: "ok" }>["reason"],
  effectMayHaveHappened: boolean,
): PluginResult {
  return {
    kind:
      reason === "invalid-request" || reason === "not-configured"
        ? "refuse"
        : "hold",
    reason,
    effectMayHaveHappened,
  };
}

function validMetricEvidence(
  reading: Record<string, unknown>,
  expected: Record<string, unknown>,
) {
  const anomalies = reading.anomalies as { rule: string; state: string }[];
  const rules = expected.rules as string[];
  return (
    typeof reading.sampleCount === "number" &&
    reading.sampleCount >= (expected.minimumSample as number) &&
    Array.isArray(anomalies) &&
    Array.isArray(rules) &&
    anomalies.length === rules.length &&
    anomalies.every(
      (entry) => entry.state === "clear" && rules.includes(entry.rule),
    ) &&
    new Set(anomalies.map((entry) => entry.rule)).size === rules.length
  );
}

export function interpretPlugin(
  request: PluginInvocation,
  raw: unknown,
  effect: boolean,
): PluginResult {
  const envelope = providerEnvelope.safeParse(raw);
  if (
    !envelope.success ||
    envelope.data.capability !== request.capability ||
    envelope.data.version !== 1 ||
    envelope.data.operation !== request.operation
  )
    return pluginFailure("invalid-response", effect);
  const response = capabilityResponses[request.capability].safeParse(
    envelope.data.data,
  );
  if (!response.success) return pluginFailure("invalid-response", effect);
  const actual = response.data as Record<string, unknown>;
  const expected = request.data as Record<string, unknown>;
  const required: Record<string, readonly string[]> = {
    "metrics:exists": ["existence"],
    "flags:exists": ["existence"],
    "metrics:observeEvidence": ["value", "sampleCount", "anomalies", "source"],
    "flags:setTarget": ["experiment", "variant", "state"],
    "flags:observeTarget": ["experiment", "variant", "state"],
    "experiments:configureSplit": [
      "variants",
      "allocations",
      "flag",
      "treatment",
      "state",
    ],
    "experiments:observeSplit": [
      "variants",
      "allocations",
      "flag",
      "treatment",
      "state",
    ],
    "experiments:assignSplit": [
      "operationId",
      "variants",
      "allocations",
      "flag",
      "treatment",
      "subject",
      "variant",
      "state",
    ],
    "experiments:end": ["state"],
  };
  if (
    required[`${request.capability}:${request.operation}`]?.some(
      (key) => !(key in actual),
    )
  )
    return pluginFailure("invalid-response", effect);
  if (
    request.capability === "experiments" &&
    (request.operation === "end" || request.operation === "observeEnd") &&
    actual.state !== "ended" &&
    actual.state !== "unknown"
  )
    return pluginFailure("invalid-response", effect);
  for (const key of [
    "service",
    "environment",
    "version",
    "flag",
    "experiment",
    "metric",
    "windowStart",
    "windowEnd",
    "alertId",
    "operationId",
    "subject",
    "variant",
    "treatment",
  ]) {
    if (key in expected && actual[key] !== expected[key])
      return pluginFailure("invalid-response", effect);
  }
  if (
    request.capability === "metrics" &&
    request.operation === "observe" &&
    (!("value" in actual) || "sampleCount" in actual)
  )
    return pluginFailure("invalid-response", effect);
  if (
    request.capability === "flags" &&
    (request.operation === "set" || request.operation === "observe") &&
    !("percentage" in actual)
  )
    return pluginFailure("invalid-response", effect);
  if (
    request.capability === "experiments" &&
    (request.operation === "configure" || request.operation === "assign") &&
    !("variants" in actual)
  )
    return pluginFailure("invalid-response", effect);
  if (
    request.capability === "metrics" &&
    request.operation === "observeEvidence"
  ) {
    if (
      actual.experiment !== expected.experiment ||
      actual.variant !== expected.variant ||
      !validMetricEvidence(actual, expected)
    )
      return pluginFailure("unknown", effect);
  }
  if (
    request.capability === "experiments" &&
    request.operation === "observeResults"
  ) {
    const results = experimentResults.safeParse(actual);
    if (!results.success) return pluginFailure("invalid-response", false);
    if (
      Date.parse(results.data.observedAt) < Date.parse(results.data.windowEnd)
    )
      return pluginFailure("stale", false);
    if (
      !results.data.groups.every((reading) =>
        validMetricEvidence(reading, expected),
      )
    )
      return pluginFailure("invalid-response", false);
  }
  if (
    (request.operation === "observeEvidence" ||
      request.operation === "observeResults") &&
    Date.parse(actual.windowEnd as string) > Date.parse(request.now)
  )
    return pluginFailure("stale", effect);
  if (
    request.capability === "experiments" &&
    request.operation === "assign" &&
    (!Array.isArray(expected.variants) ||
      JSON.stringify(actual.variants) !== JSON.stringify(expected.variants) ||
      !expected.variants.includes(actual.variant))
  )
    return pluginFailure("invalid-response", effect);
  if (
    ("percentage" in expected && actual.percentage !== expected.percentage) ||
    ("variants" in expected &&
      JSON.stringify(actual.variants) !== JSON.stringify(expected.variants)) ||
    ("allocations" in expected &&
      JSON.stringify(actual.allocations) !==
        JSON.stringify(expected.allocations))
  )
    return pluginFailure("unknown", effect);
  const age = Date.parse(request.now) - Date.parse(actual.observedAt as string);
  if (
    !Number.isFinite(age) ||
    !Number.isFinite(request.maxAgeMs) ||
    request.maxAgeMs < 0 ||
    age < 0 ||
    age > request.maxAgeMs
  )
    return pluginFailure("stale", effect);
  if (
    actual.existence === "unknown" ||
    actual.state === "unknown" ||
    actual.state === "pending" ||
    actual.state === "failed"
  )
    return pluginFailure("unknown", effect);
  return { kind: "ok", data: response.data };
}
