import { capabilityRequests, capabilityResponses } from "@quatilo/contracts";
import { z } from "zod";

export function observeMetric(
  input: unknown,
  request: unknown,
  operation = "observe",
): unknown {
  const data = z.record(z.string(), z.unknown()).safeParse(request);
  const scenario = z
    .object({
      now: z.iso.datetime(),
    })
    .safeParse(input);
  if (!data.success || !scenario.success) return null;
  if (operation === "exists") {
    const resource = z.strictObject({
      metric: z.string().min(1),
      service: z.string().min(1),
      environment: z.string().min(1),
    });
    const query = resource.safeParse(data.data);
    const inventory = z
      .object({ resources: z.array(resource) })
      .safeParse(input);
    if (!query.success || !inventory.success) return null;
    return {
      ...query.data,
      existence: inventory.data.resources.some(
        (item) =>
          item.metric === query.data.metric &&
          item.service === query.data.service &&
          item.environment === query.data.environment,
      )
        ? "present"
        : "absent",
      observedAt: scenario.data.now,
    };
  }
  if (operation !== "observe" && operation !== "observeEvidence") return null;
  if (!capabilityRequests.metrics[operation].safeParse(request).success)
    return null;
  const observations = z
    .object({ observations: z.array(z.unknown()) })
    .safeParse(input);
  if (!observations.success) return null;
  const keys = [
    "metric",
    "service",
    "environment",
    "windowStart",
    "windowEnd",
    "experiment",
    "variant",
  ];
  const matches = observations.data.observations.flatMap((item) => {
    const candidate = z
      .object({ observation: z.record(z.string(), z.unknown()) })
      .safeParse(item);
    return candidate.success &&
      ("sampleCount" in candidate.data.observation ||
        "anomalies" in candidate.data.observation) ===
        (operation === "observeEvidence") &&
      keys.every((key) => candidate.data.observation[key] === data.data[key])
      ? [item]
      : [];
  });
  if (matches.length !== 1) return null;
  const match = matches[0];
  const valid = z
    .object({ availableAt: z.iso.datetime(), observation: z.unknown() })
    .safeParse(match);
  if (
    !valid.success ||
    Date.parse(valid.data.availableAt) > Date.parse(scenario.data.now)
  )
    return null;
  if (operation === "observe") {
    const observation = capabilityResponses.metrics.safeParse(
      valid.data.observation,
    );
    return observation.success &&
      "value" in observation.data &&
      !("sampleCount" in observation.data)
      ? observation.data
      : null;
  }
  return valid.data.observation;
}
