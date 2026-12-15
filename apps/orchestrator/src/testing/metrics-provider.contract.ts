import { expect, test } from "bun:test";
import { pluginConformance } from "@quatilo/contracts/testing";
import type { CapabilityPlugins } from "../ports.ts";

const identity = {
  metric: "orders",
  service: "shop",
  environment: "stage",
  windowStart: "2026-12-12T00:00:00Z",
  windowEnd: "2026-12-12T00:01:00Z",
};
const observedAt = "2026-12-12T00:01:00Z";
const observation = { ...identity, value: 0, source: "simulated", observedAt };
const request = {
  capability: "metrics" as const,
  operation: "observe",
  data: identity,
  now: observedAt,
  maxAgeMs: 1000,
};

export function metricsProviderContract(
  create: (scenario: unknown, now?: string) => Promise<CapabilityPlugins>,
) {
  const fixture = {
    now: observedAt,
    resources: [{ metric: "orders", service: "shop", environment: "stage" }],
    observations: [{ availableAt: observedAt, observation }],
  };
  pluginConformance(
    { capability: "metrics", version: 1, operation: "observe", data: identity },
    async (input) => {
      const result = await (await create(fixture)).invoke(request);
      if (result.kind !== "ok") throw new Error("expected observation");
      return { ...input, data: result.data };
    },
  );
  test("returns the exact observation, including explicit zero", async () => {
    const result = await (await create(fixture)).invoke(request);
    expect(result).toEqual({ kind: "ok", data: observation });
  });
  test("selects legacy, service evidence and group evidence by shape", async () => {
    const serviceEvidence = {
      ...observation,
      value: 1,
      sampleCount: 10,
      anomalies: [{ rule: "latency", state: "clear" }],
    };
    const groupEvidence = {
      ...serviceEvidence,
      value: 2,
      experiment: "checkout",
      variant: "treatment",
    };
    const scenario = {
      ...fixture,
      observations: [observation, serviceEvidence, groupEvidence].map(
        (item) => ({ availableAt: observedAt, observation: item }),
      ),
    };
    const plugin = await create(scenario);
    const evidenceRequest = {
      ...request,
      operation: "observeEvidence",
      data: { ...identity, minimumSample: 10, rules: ["latency"] },
    };
    expect(await plugin.invoke(request)).toEqual({
      kind: "ok",
      data: observation,
    });
    expect(await plugin.invoke(evidenceRequest)).toEqual({
      kind: "ok",
      data: serviceEvidence,
    });
    expect(
      await plugin.invoke({
        ...evidenceRequest,
        data: {
          ...evidenceRequest.data,
          experiment: "checkout",
          variant: "treatment",
        },
      }),
    ).toEqual({ kind: "ok", data: groupEvidence });
    for (const item of [observation, serviceEvidence, groupEvidence]) {
      const duplicate = await create({
        ...scenario,
        observations: [
          ...scenario.observations,
          { availableAt: observedAt, observation: item },
        ],
      });
      const call =
        item === observation
          ? request
          : {
              ...evidenceRequest,
              data:
                item === groupEvidence
                  ? {
                      ...evidenceRequest.data,
                      experiment: "checkout",
                      variant: "treatment",
                    }
                  : evidenceRequest.data,
            };
      expect((await duplicate.invoke(call)).kind).toBe("hold");
    }
  });
  test("does not substitute a different identity", async () => {
    const plugin = await create(fixture);
    for (const key of ["metric", "service", "environment"] as const) {
      const result = await plugin.invoke({
        ...request,
        data: { ...identity, [key]: "other" },
      });
      expect(result.kind).toBe("hold");
    }
    for (const data of [
      { ...identity, windowStart: "2026-12-11T23:59:00Z" },
      { ...identity, windowEnd: "2026-12-12T00:02:00Z" },
    ]) {
      expect((await plugin.invoke({ ...request, data })).kind).toBe("hold");
    }
  });
  test("unavailable and duplicate observations never succeed", async () => {
    for (const scenario of [
      { ...fixture, now: "2026-12-12T00:00:00Z" },
      { ...fixture, now: "2026-12-12" },
      { ...fixture, now: "2026-02-30T00:01:00Z" },
      {
        ...fixture,
        observations: [
          { ...fixture.observations[0], availableAt: "2026-12-12T00:01:00" },
        ],
      },
      { ...fixture, observations: [] },
      {
        ...fixture,
        observations: [{ availableAt: observedAt, observation: null }],
      },
      {
        ...fixture,
        observations: [...fixture.observations, ...fixture.observations],
      },
    ]) {
      expect((await (await create(scenario)).invoke(request)).kind).toBe(
        "hold",
      );
    }
  });
  test("ignores unrelated invalid observations", async () => {
    const scenario = {
      ...fixture,
      observations: [
        ...fixture.observations,
        { observation: null },
        { observation: "invalid" },
      ],
    };
    expect((await (await create(scenario)).invoke(request)).kind).toBe("ok");
  });
  test("refuses an empty window", async () => {
    const result = await (await create(fixture)).invoke({
      ...request,
      data: { ...identity, windowStart: identity.windowEnd },
    });
    expect(result).toEqual({
      kind: "refuse",
      reason: "invalid-request",
      effectMayHaveHappened: false,
    });
  });
  test("old or future observations hold", async () => {
    for (const now of ["2026-12-12T00:00:00Z", "2026-12-12T00:02:00Z"]) {
      expect((await (await create(fixture, now)).invoke(request)).kind).toBe(
        "hold",
      );
    }
  });
  test("reports resource existence by its complete identity", async () => {
    const plugin = await create(fixture);
    const data = { metric: "orders", service: "shop", environment: "stage" };
    const exists = { ...request, operation: "exists", data };
    expect(await plugin.invoke(exists)).toEqual({
      kind: "ok",
      data: { ...data, existence: "present", observedAt },
    });
    for (const key of ["metric", "service", "environment"] as const) {
      const other = { ...data, [key]: "other" };
      expect(await plugin.invoke({ ...exists, data: other })).toEqual({
        kind: "ok",
        data: { ...other, existence: "absent", observedAt },
      });
    }
    expect(
      (await (await create({ ...fixture, now: "invalid" })).invoke(exists))
        .kind,
    ).toBe("hold");
    for (const resources of [undefined, null, [{}]]) {
      expect(
        (await (await create({ ...fixture, resources })).invoke(exists)).kind,
      ).toBe("hold");
    }
  });
  test("returns exact group and service-wide evidence without inventing rules", async () => {
    const group = { experiment: "checkout", variant: "treatment" };
    const evidence = {
      ...identity,
      ...group,
      value: 0,
      sampleCount: 42,
      anomalies: [
        { rule: "latency", state: "unknown" },
        { rule: "errors", state: "detected" },
      ],
      source: "simulated",
      observedAt,
    };
    const serviceEvidence = {
      ...identity,
      value: 1,
      sampleCount: 50,
      anomalies: [{ rule: "other", state: "clear" }],
      source: "simulated",
      observedAt,
    };
    const scenario = {
      ...fixture,
      observations: [
        ...fixture.observations,
        { availableAt: observedAt, observation: evidence },
        { availableAt: observedAt, observation: serviceEvidence },
      ],
    };
    const plugin = await create(scenario);
    const data = {
      ...identity,
      ...group,
      minimumSample: 10,
      rules: ["latency", "errors"],
    };
    const call = { ...request, operation: "observeEvidence", data };
    expect((await plugin.invoke(call)).kind).toBe("hold");
    const clearEvidence = {
      ...evidence,
      anomalies: [
        { rule: "latency", state: "clear" },
        { rule: "errors", state: "clear" },
      ],
    };
    expect(
      await (
        await create({
          ...fixture,
          observations: [
            { availableAt: observedAt, observation: clearEvidence },
          ],
        })
      ).invoke(call),
    ).toEqual({ kind: "ok", data: clearEvidence });
    expect(
      await (
        await create({
          ...fixture,
          observations: [
            {
              availableAt: observedAt,
              observation: {
                ...serviceEvidence,
                anomalies: [{ rule: "latency", state: "clear" }],
              },
            },
          ],
        })
      ).invoke({
        ...call,
        data: { ...identity, minimumSample: 10, rules: ["latency"] },
      }),
    ).toEqual({
      kind: "ok",
      data: {
        ...serviceEvidence,
        anomalies: [{ rule: "latency", state: "clear" }],
      },
    });
    expect(
      (
        await plugin.invoke({
          ...call,
          data: { ...data, variant: "control" },
        })
      ).kind,
    ).toBe("hold");
    expect(
      (
        await plugin.invoke({
          ...call,
          data: { ...identity, minimumSample: 10, rules: ["latency"] },
        })
      ).kind,
    ).toBe("hold");
  });
  test("legacy and incomplete evidence cannot satisfy an enriched read", async () => {
    const data = { ...identity, minimumSample: 10, rules: ["latency"] };
    const call = { ...request, operation: "observeEvidence", data };
    for (const candidate of [
      observation,
      { ...observation, sampleCount: 10, anomalies: [] },
      {
        ...observation,
        sampleCount: 10,
        anomalies: [{ rule: "wrong", state: "clear" }],
      },
      {
        ...observation,
        sampleCount: 9,
        anomalies: [{ rule: "latency", state: "clear" }],
      },
      {
        ...observation,
        sampleCount: 10,
        anomalies: [
          { rule: "latency", state: "clear" },
          { rule: "latency", state: "clear" },
        ],
      },
    ]) {
      const plugin = await create({
        ...fixture,
        observations: [{ availableAt: observedAt, observation: candidate }],
      });
      expect((await plugin.invoke(call)).kind).toBe("hold");
    }
  });
}
