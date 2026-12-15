import { z } from "zod";
import { safeName } from "./runner/step-request";

const name = z.string().min(1);
const allocation = z.number().int().min(1).max(99);
const metricFields = {
  name,
  minimumSample: z.number().int().nonnegative(),
  anomalyRules: z
    .array(name)
    .refine((rules) => new Set(rules).size === rules.length),
};

const rolloutFields = {
  version: z.literal(1),
  area: safeName,
  service: safeName,
  environment: name,
  flag: name,
  experiment: z
    .strictObject({
      name,
      variants: z.tuple([name, name]),
      allocations: z.tuple([allocation, allocation]),
      treatment: name,
    })
    .refine(
      ({ variants, allocations, treatment }) =>
        variants[0] !== variants[1] &&
        allocations[0] + allocations[1] === 100 &&
        treatment === variants[1],
    ),
  productMetric: z.strictObject(metricFields),
  protectionMetrics: z
    .array(
      z.strictObject({
        ...metricFields,
        worseWhen: z.enum(["higher", "lower"]),
        absoluteLimit: z.number().finite().nonnegative(),
      }),
    )
    .min(1),
  decisionCriteria: name,
  irreversibleEffects: z.array(
    z.strictObject({ description: name, responsible: name }),
  ),
};
const duration = z.number().int().positive();

export const rolloutSchema = z
  .union([
    z.strictObject({
      ...rolloutFields,
      minimumWindowDays: duration,
      checkEveryHours: duration,
    }),
    z.strictObject({
      ...rolloutFields,
      minimumWindowMinutes: duration,
      checkEveryMinutes: duration,
    }),
  ])
  .refine(({ productMetric, protectionMetrics }) => {
    const names = [productMetric.name, ...protectionMetrics.map((m) => m.name)];
    return new Set(names).size === names.length;
  });

export type Rollout = z.infer<typeof rolloutSchema>;

export function parseRollout(
  bytes: Uint8Array,
): { success: true; data: Rollout } | { success: false } {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const result = rolloutSchema.safeParse(JSON.parse(text));
    return result.success
      ? { success: true, data: result.data }
      : { success: false };
  } catch {
    return { success: false };
  }
}
