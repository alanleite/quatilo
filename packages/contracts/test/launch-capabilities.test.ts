import { expect, test } from "bun:test";
import { capabilityRequests, capabilityResponses } from "../src/index";

test("launch resource existence uses a separate identity and state", () => {
  expect(
    capabilityRequests.flags.exists.safeParse({
      flag: "checkout",
      environment: "production",
    }).success,
  ).toBe(true);
  expect(
    capabilityRequests.metrics.exists.safeParse({
      metric: "errors",
      service: "shop",
      environment: "production",
    }).success,
  ).toBe(true);
  expect(
    capabilityResponses.flags.safeParse({
      flag: "checkout",
      environment: "production",
      existence: "unknown",
      observedAt: "2026-12-14T00:00:00Z",
    }).success,
  ).toBe(true);
});

test("split configuration binds two variants, allocation, flag and treatment", () => {
  const data = {
    experiment: "checkout",
    operationId: "configure-1",
    variants: ["A", "B"],
    allocations: [20, 80],
    flag: "checkout",
    treatment: "B",
  };
  expect(
    capabilityRequests.experiments.configureSplit.safeParse(data).success,
  ).toBe(true);
  for (const invalid of [
    { ...data, variants: ["A", "A"] },
    { ...data, allocations: [20, 70] },
    { ...data, allocations: [0, 100] },
    { ...data, treatment: "C" },
    { ...data, flag: "" },
  ])
    expect(
      capabilityRequests.experiments.configureSplit.safeParse(invalid).success,
    ).toBe(false);
  expect(
    capabilityRequests.experiments.end.safeParse({
      experiment: "checkout",
      operationId: "end",
    }).success,
  ).toBe(true);
  expect(
    capabilityRequests.flags.setTarget.safeParse({
      flag: "checkout",
      environment: "prod",
      operationId: "target",
      experiment: "checkout",
      variant: "B",
    }).success,
  ).toBe(true);
});

test("evidence request and response require complete group and anomaly data", () => {
  const data = {
    metric: "errors",
    service: "shop",
    environment: "prod",
    windowStart: "2026-12-14T00:00:00Z",
    windowEnd: "2026-12-14T00:01:00Z",
    minimumSample: 10,
    rules: ["missing-data"],
    experiment: "checkout",
    variant: "B",
  };
  expect(
    capabilityRequests.metrics.observeEvidence.safeParse(data).success,
  ).toBe(true);
  expect(
    capabilityRequests.metrics.observeEvidence.safeParse({
      ...data,
      variant: undefined,
    }).success,
  ).toBe(false);
  expect(
    capabilityRequests.metrics.observeEvidence.safeParse({
      ...data,
      rules: ["x", "x"],
    }).success,
  ).toBe(false);
  expect(
    capabilityRequests.metrics.observeEvidence.safeParse({
      ...data,
      minimumSample: -1,
    }).success,
  ).toBe(false);
  const { minimumSample: _minimumSample, rules: _rules, ...identity } = data;
  expect(
    capabilityResponses.metrics.safeParse({
      ...identity,
      value: 0,
      sampleCount: 10,
      anomalies: [{ rule: "missing-data", state: "clear" }],
      source: "simulated",
      observedAt: data.windowEnd,
    }).success,
  ).toBe(true);
  expect(
    capabilityResponses.metrics.safeParse({
      ...identity,
      value: 0,
      sampleCount: -1,
      anomalies: [],
      source: "simulated",
      observedAt: data.windowEnd,
    }).success,
  ).toBe(false);
});
