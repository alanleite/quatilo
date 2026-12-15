import { z } from "zod";

export const capability = z.enum([
  "deploy",
  "flags",
  "experiments",
  "metrics",
  "alerts",
]);
export type Capability = z.infer<typeof capability>;
const name = z.string().min(1);
const time = z.iso.datetime();
const operationId = name;
const state = z.enum(["pending", "applied", "failed", "unknown"]);
const variants = z
  .array(name)
  .min(2)
  .refine((items) => new Set(items).size === items.length);
const splitFields = {
  experiment: name,
  operationId,
  variants: z.tuple([name, name]),
  allocations: z.tuple([
    z.number().int().min(1).max(99),
    z.number().int().min(1).max(99),
  ]),
  flag: name,
  treatment: name,
};
const validSplit = (value: {
  variants: [string, string];
  allocations: [number, number];
  treatment: string;
}) =>
  value.variants[0] !== value.variants[1] &&
  value.allocations[0] + value.allocations[1] === 100 &&
  value.treatment === value.variants[1];
const split = z.strictObject(splitFields).refine(validSplit);
const flagTarget = {
  flag: name,
  environment: name,
  operationId,
  experiment: name,
  variant: name,
};
const metricIdentity = {
  metric: name,
  service: name,
  environment: name,
  windowStart: time,
  windowEnd: time,
};
const groupIdentity = { experiment: name.optional(), variant: name.optional() };
const evidenceRules = {
  minimumSample: z.number().int().nonnegative(),
  rules: z.array(name).refine((rules) => new Set(rules).size === rules.length),
};
const evidenceValues = {
  value: z.number().finite(),
  sampleCount: z.number().int().nonnegative(),
  anomalies: z.array(
    z.strictObject({
      rule: name,
      state: z.enum(["clear", "detected", "unknown"]),
    }),
  ),
};
const comparisonIdentity = {
  ...metricIdentity,
  experiment: name,
  variants: z.tuple([name, name]).refine(([a, b]) => a !== b),
};
const validWindow = (window: { windowStart: string; windowEnd: string }) =>
  Date.parse(window.windowStart) < Date.parse(window.windowEnd);
const evidenceRequest = z
  .strictObject({
    ...metricIdentity,
    ...groupIdentity,
    ...evidenceRules,
  })
  .refine(
    (value) =>
      validWindow(value) &&
      (value.experiment === undefined) === (value.variant === undefined),
  );
const evidenceResponse = z
  .strictObject({
    ...metricIdentity,
    ...groupIdentity,
    ...evidenceValues,
    source: name,
    observedAt: time,
  })
  .refine(
    (value) =>
      validWindow(value) &&
      (value.experiment === undefined) === (value.variant === undefined),
  );
const existence = z.enum(["present", "absent", "unknown"]);
const resultGroup = z.strictObject({ variant: name, ...evidenceValues });
export const experimentResults = z
  .strictObject({
    ...comparisonIdentity,
    groups: z.tuple([resultGroup, resultGroup]),
    source: name.max(200),
    observedAt: time,
  })
  .refine(
    ({ groups, variants, ...window }) =>
      validWindow(window) &&
      groups[0].variant === variants[0] &&
      groups[1].variant === variants[1],
  );

export const capabilityRequests = {
  deploy: {
    deploy: z.strictObject({
      service: name,
      environment: name,
      version: name,
      operationId,
    }),
    rollback: z.strictObject({
      service: name,
      environment: name,
      version: name,
      operationId,
    }),
    observe: z.strictObject({
      service: name,
      environment: name,
      version: name,
      operationId,
    }),
  },
  flags: {
    exists: z.strictObject({ flag: name, environment: name }),
    setTarget: z.strictObject(flagTarget),
    observeTarget: z.union([
      z.strictObject({ flag: name, environment: name, operationId }),
      z.strictObject(flagTarget),
    ]),
    set: z.strictObject({
      flag: name,
      environment: name,
      percentage: z.number().min(0).max(100),
      operationId,
    }),
    observe: z.strictObject({ flag: name, environment: name, operationId }),
  },
  experiments: {
    observeResults: z
      .strictObject({ ...comparisonIdentity, ...evidenceRules })
      .refine(validWindow),
    configureSplit: split,
    observeSplit: split,
    assignSplit: z.strictObject({ experiment: name, subject: name }),
    end: z.strictObject({ experiment: name, operationId }),
    observeEnd: z.strictObject({ experiment: name, operationId }),
    configure: z.strictObject({ experiment: name, variants, operationId }),
    assign: z.strictObject({ experiment: name, subject: name, variants }),
    observe: z.strictObject({ experiment: name, operationId }),
  },
  metrics: {
    exists: z.strictObject({ metric: name, service: name, environment: name }),
    observeEvidence: evidenceRequest,
    observe: z
      .strictObject({
        metric: name,
        service: name,
        environment: name,
        windowStart: time,
        windowEnd: time,
      })
      .refine(
        (window) =>
          Date.parse(window.windowStart) < Date.parse(window.windowEnd),
      ),
  },
  alerts: {
    send: z.strictObject({ alertId: name, message: name, operationId }),
    observe: z.strictObject({ alertId: name, operationId }),
  },
} as const;

export const capabilityResponses = {
  deploy: z.strictObject({
    service: name,
    environment: name,
    version: name,
    operationId,
    state,
    observedAt: time,
  }),
  flags: z.union([
    z.strictObject({
      flag: name,
      environment: name,
      operationId,
      percentage: z.number().min(0).max(100),
      state,
      observedAt: time,
    }),
    z.strictObject({
      flag: name,
      environment: name,
      existence,
      observedAt: time,
    }),
    z.strictObject({
      ...flagTarget,
      state,
      observedAt: time,
    }),
  ]),
  experiments: z.union([
    experimentResults,
    z
      .strictObject({ ...splitFields, state, observedAt: time })
      .refine(validSplit),
    z.strictObject({
      experiment: name,
      operationId,
      state: z.enum(["ended", "unknown"]),
      observedAt: time,
    }),
    z
      .strictObject({
        experiment: name,
        operationId,
        variants: z.tuple([name, name]),
        allocations: z.tuple([
          z.number().int().min(1).max(99),
          z.number().int().min(1).max(99),
        ]),
        flag: name,
        treatment: name,
        subject: name,
        variant: name,
        state,
        observedAt: time,
      })
      .refine(
        (value) =>
          value.variants[0] !== value.variants[1] &&
          value.allocations[0] + value.allocations[1] === 100 &&
          value.treatment === value.variants[1] &&
          value.variants.includes(value.variant),
      ),
    z.strictObject({
      experiment: name,
      operationId,
      variants,
      state,
      observedAt: time,
    }),
    z.strictObject({
      experiment: name,
      subject: name,
      variant: name,
      variants,
      state,
      observedAt: time,
    }),
  ]),
  metrics: z.union([
    z.strictObject({
      metric: name,
      service: name,
      environment: name,
      windowStart: time,
      windowEnd: time,
      value: z.number().finite(),
      source: name,
      observedAt: time,
    }),
    z.strictObject({
      metric: name,
      service: name,
      environment: name,
      existence,
      observedAt: time,
    }),
    evidenceResponse,
  ]),
  alerts: z.strictObject({
    alertId: name,
    operationId,
    state: z.enum(["pending", "sent", "failed", "unknown"]),
    observedAt: time,
  }),
} as const;

export const providerEnvelope = z.strictObject({
  capability,
  version: z.literal(1),
  operation: name,
  data: z.unknown(),
});

export type CapabilityRequest = z.infer<typeof providerEnvelope>;
