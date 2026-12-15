import { expect, test } from "bun:test";
import { observeMetric } from "../src/domain/metrics-scenario.ts";
import { createMetricsFake } from "../src/testing/metrics-provider.fake.ts";

const identity = {
  metric: "orders",
  service: "shop",
  environment: "stage",
  windowStart: "2026-12-12T00:00:00Z",
  windowEnd: "2026-12-12T00:01:00Z",
};
const now = identity.windowEnd;
const resource = {
  metric: identity.metric,
  service: identity.service,
  environment: identity.environment,
};
const group = { experiment: "checkout", variant: "treatment" };
const evidence = {
  ...identity,
  ...group,
  value: 0,
  sampleCount: 1,
  anomalies: [{ rule: "wrong", state: "unknown" }],
  source: "simulated",
  observedAt: now,
};
const fixture = {
  now,
  resources: [resource],
  observations: [{ availableAt: now, observation: evidence }],
};

test("resource existence requires a complete valid inventory and clock", () => {
  expect(observeMetric(fixture, resource, "exists")).toEqual({
    ...resource,
    existence: "present",
    observedAt: now,
  });
  expect(
    observeMetric(fixture, { ...resource, service: "other" }, "exists"),
  ).toEqual({
    ...resource,
    service: "other",
    existence: "absent",
    observedAt: now,
  });
  for (const resources of [undefined, null, [{}]]) {
    expect(
      observeMetric({ ...fixture, resources }, resource, "exists"),
    ).toBeNull();
  }
  expect(
    observeMetric(
      { ...fixture, now: "2026-02-30T00:00:00Z" },
      resource,
      "exists",
    ),
  ).toBeNull();
});

test("evidence matches group identity and preserves provider evidence", () => {
  const request = {
    ...identity,
    ...group,
    minimumSample: 10,
    rules: ["latency"],
  };
  expect(observeMetric(fixture, request, "observeEvidence")).toEqual(evidence);
  expect(
    observeMetric(
      fixture,
      { ...request, variant: "control" },
      "observeEvidence",
    ),
  ).toBeNull();
  expect(
    observeMetric(
      fixture,
      { ...identity, minimumSample: 10, rules: ["latency"] },
      "observeEvidence",
    ),
  ).toBeNull();
  expect(
    observeMetric(
      { ...fixture, now: identity.windowStart },
      request,
      "observeEvidence",
    ),
  ).toBeNull();
  expect(
    observeMetric(
      {
        ...fixture,
        observations: [...fixture.observations, ...fixture.observations],
      },
      request,
      "observeEvidence",
    ),
  ).toBeNull();
  const {
    experiment: _experiment,
    variant: _variant,
    ...serviceEvidence
  } = evidence;
  const serviceRequest = { ...identity, minimumSample: 10, rules: ["latency"] };
  expect(
    observeMetric(
      {
        ...fixture,
        observations: [
          ...fixture.observations,
          { availableAt: now, observation: serviceEvidence },
        ],
      },
      serviceRequest,
      "observeEvidence",
    ),
  ).toEqual(serviceEvidence);
  expect(
    observeMetric(
      fixture,
      { ...serviceRequest, experiment: group.experiment },
      "observeEvidence",
    ),
  ).toBeNull();
});

test("the fake provider returns missing, wrong and unknown rule evidence unchanged", async () => {
  const request = {
    capability: "metrics" as const,
    operation: "observeEvidence",
    data: { ...identity, ...group, minimumSample: 10, rules: ["latency"] },
    now,
    maxAgeMs: 1000,
  };
  for (const anomalies of [
    [],
    [{ rule: "wrong", state: "clear" }],
    [{ rule: "latency", state: "unknown" }],
  ]) {
    const observation = { ...evidence, anomalies };
    const provider = createMetricsFake({
      ...fixture,
      observations: [{ availableAt: now, observation }],
    });
    expect((await provider(request)).data).toEqual(observation);
  }
});
