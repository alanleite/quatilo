import { expect, test } from "bun:test";
import { interpretPlugin } from "../src/domain/capability-plugins.ts";
import { createFakeCapabilityPlugins } from "../src/testing/capability-plugins.fake.ts";

const now = "2026-12-12T00:00:00Z";
const common = { now, maxAgeMs: 1000 };
const configuration = {
  experiment: "checkout",
  operationId: "op",
  variants: ["control", "treatment"],
  allocations: [50, 50],
  flag: "checkout-flag",
  treatment: "treatment",
};

test("results require exact completed-window identity and valid evidence for both groups", () => {
  const identity = {
    service: "checkout",
    environment: "test",
    experiment: "checkout",
    metric: "orders",
    windowStart: "2026-12-11T00:00:00Z",
    windowEnd: now,
    variants: ["control", "treatment"],
  };
  const request = {
    ...common,
    capability: "experiments" as const,
    operation: "observeResults",
    data: { ...identity, minimumSample: 5, rules: ["balance"] },
  };
  const control = {
    variant: "control",
    value: 0,
    sampleCount: 5,
    anomalies: [{ rule: "balance", state: "clear" }],
  };
  const treatment = { ...control, variant: "treatment", value: -2 };
  const evidence = {
    ...identity,
    source: "test",
    observedAt: now,
    groups: [control, treatment],
  };
  const check = (data: unknown) =>
    interpretPlugin(
      request,
      {
        capability: request.capability,
        operation: request.operation,
        version: 1,
        data,
      },
      false,
    );
  expect(check(evidence).kind).toBe("ok");
  for (const data of [
    { ...evidence, groups: [treatment, control] },
    { ...evidence, groups: [control, { ...treatment, sampleCount: 4 }] },
    {
      ...evidence,
      groups: [
        control,
        { ...treatment, anomalies: [{ rule: "balance", state: "detected" }] },
      ],
    },
    { ...evidence, groups: [control, { ...treatment, value: Infinity }] },
    { ...evidence, groups: [control] },
    { ...evidence, experiment: "other" },
    { ...evidence, service: "other" },
    { ...evidence, observedAt: "2026-12-11T23:59:59.999Z" },
    { ...configuration, observedAt: now, state: "applied" },
  ])
    expect(check(data)).toMatchObject({
      kind: "hold",
      effectMayHaveHappened: false,
    });
});

test("fake host reconciles full intent and distinguishes an end", async () => {
  let reply: Record<string, unknown> = {};
  const host = createFakeCapabilityPlugins(
    {
      experiments: async (request) => ({
        capability: request.capability,
        version: 1,
        operation: request.operation,
        data: reply,
      }),
      flags: async (request) => ({
        capability: request.capability,
        version: 1,
        operation: request.operation,
        data: reply,
      }),
    },
    { now: () => now },
  );
  const split = {
    capability: "experiments" as const,
    operation: "observeSplit",
    data: configuration,
    ...common,
  };
  reply = { ...configuration, state: "applied", observedAt: now };
  expect((await host.invoke(split)).kind).toBe("ok");
  for (const change of [
    { variants: ["control", "other"], treatment: "other" },
    { allocations: [40, 60] },
    { flag: "other" },
    { treatment: "control" },
    { state: "unknown" },
  ]) {
    reply = { ...configuration, state: "applied", observedAt: now, ...change };
    expect(await host.invoke(split)).toMatchObject({
      kind: "hold",
      effectMayHaveHappened: false,
    });
  }
  const target = {
    flag: "checkout-flag",
    environment: "stage",
    operationId: "target",
    experiment: "checkout",
    variant: "treatment",
  };
  const flagRequest = {
    capability: "flags" as const,
    operation: "observeTarget",
    data: target,
    ...common,
  };
  reply = { ...target, state: "applied", observedAt: now };
  expect((await host.invoke(flagRequest)).kind).toBe("ok");
  for (const change of [
    { experiment: "other" },
    { variant: "control" },
    { flag: "other" },
    { state: "unknown" },
  ]) {
    reply = { ...target, state: "applied", observedAt: now, ...change };
    expect((await host.invoke(flagRequest)).kind).toBe("hold");
  }
  const end = {
    capability: "experiments" as const,
    operation: "observeEnd",
    data: { experiment: "checkout", operationId: "end" },
    ...common,
  };
  reply = { ...end.data, state: "ended", observedAt: now };
  expect((await host.invoke(end)).kind).toBe("ok");
  reply = { ...end.data, state: "unknown", observedAt: now };
  expect((await host.invoke(end)).kind).toBe("hold");
  reply = {
    ...configuration,
    operationId: "end",
    state: "applied",
    observedAt: now,
  };
  expect((await host.invoke(end)).kind).toBe("hold");
  reply = {
    experiment: "checkout",
    operationId: "end",
    variants: ["control", "treatment"],
    state: "ended",
    observedAt: now,
  };
  expect((await host.invoke(end)).kind).toBe("hold");
  reply = {
    experiment: configuration.experiment,
    operationId: configuration.operationId,
    variants: configuration.variants,
    state: "applied",
    observedAt: now,
  };
  expect((await host.invoke(split)).kind).toBe("hold");
  reply = { ...target, state: "applied", observedAt: now };
  expect(
    (
      await host.invoke({
        ...flagRequest,
        data: {
          flag: target.flag,
          environment: target.environment,
          operationId: target.operationId,
        },
      })
    ).kind,
  ).toBe("ok");
});

test("evidence window cannot end after the post-response clock", async () => {
  const postResponse = "2026-12-12T00:00:01Z";
  const host = createFakeCapabilityPlugins(
    {
      metrics: async (request) => {
        const {
          minimumSample: _,
          rules: __,
          ...identity
        } = request.data as Record<string, unknown>;
        return {
          capability: "metrics",
          version: 1,
          operation: request.operation,
          data: {
            ...identity,
            value: 1,
            sampleCount: 1,
            anomalies: [],
            source: "test",
            observedAt: postResponse,
          },
        };
      },
    },
    { now: () => postResponse },
  );
  const request = {
    capability: "metrics" as const,
    operation: "observeEvidence",
    data: {
      metric: "orders",
      service: "shop",
      environment: "stage",
      windowStart: "2026-12-11T23:59:00Z",
      windowEnd: postResponse,
      minimumSample: 1,
      rules: [],
    },
    ...common,
  };
  expect((await host.invoke(request)).kind).toBe("ok");
  expect(
    (
      await host.invoke({
        ...request,
        data: { ...request.data, windowEnd: "2026-12-12T00:00:02Z" },
      })
    ).kind,
  ).toBe("hold");
  const legacyHost = createFakeCapabilityPlugins(
    {
      metrics: async (invocation) => ({
        capability: "metrics",
        version: 1,
        operation: "observe",
        data: {
          ...(invocation.data as object),
          value: 1,
          source: "test",
          observedAt: postResponse,
        },
      }),
    },
    { now: () => postResponse },
  );
  const { minimumSample: _, rules: __, ...legacyData } = request.data;
  const legacy = { ...request, operation: "observe", data: legacyData };
  expect((await legacyHost.invoke(legacy)).kind).toBe("ok");
  expect(
    (
      await legacyHost.invoke({
        ...legacy,
        data: { ...legacyData, windowEnd: "2026-12-12T00:00:02Z" },
      })
    ).kind,
  ).toBe("ok");
});

test("legacy metric reads reject enriched service and group responses", () => {
  const data = {
    metric: "orders",
    service: "shop",
    environment: "stage",
    windowStart: "2026-12-11T23:59:00Z",
    windowEnd: now,
  };
  const request = {
    capability: "metrics" as const,
    operation: "observe",
    data,
    ...common,
  };
  const answer = {
    capability: "metrics",
    version: 1,
    operation: "observe",
    data: { ...data, value: 1, source: "test", observedAt: now },
  };
  expect(interpretPlugin(request, answer, false).kind).toBe("ok");
  for (const group of [{}, { experiment: "checkout", variant: "treatment" }]) {
    expect(
      interpretPlugin(
        request,
        {
          ...answer,
          data: { ...answer.data, ...group, sampleCount: 10, anomalies: [] },
        },
        false,
      ),
    ).toMatchObject({ kind: "hold", reason: "invalid-response" });
  }
});

test("existence requires the requested identity, freshness and a known answer", () => {
  for (const [capability, data] of [
    ["metrics", { metric: "orders", service: "shop", environment: "stage" }],
    ["flags", { flag: "checkout", environment: "stage" }],
  ] as const) {
    const request = { capability, operation: "exists", data, ...common };
    const answer = {
      capability,
      version: 1,
      operation: "exists",
      data: { ...data, existence: "present", observedAt: now },
    };
    expect(interpretPlugin(request, answer, false).kind).toBe("ok");
    for (const change of [
      { environment: "prod" },
      { existence: "unknown" },
      { observedAt: "2026-12-11T23:59:58Z" },
      { observedAt: "2026-12-12T00:00:01Z" },
      { existence: undefined },
    ]) {
      expect(
        interpretPlugin(
          request,
          { ...answer, data: { ...answer.data, ...change } },
          false,
        ).kind,
      ).toBe("hold");
    }
    expect(
      interpretPlugin(
        request,
        { ...answer, data: { ...data, state: "applied", observedAt: now } },
        false,
      ).kind,
    ).toBe("hold");
  }
});

test("evidence matches group, window, sample and every requested anomaly rule", () => {
  const data = {
    metric: "orders",
    service: "shop",
    environment: "stage",
    windowStart: "2026-12-11T23:59:00Z",
    windowEnd: now,
    minimumSample: 10,
    rules: ["latency", "errors"],
    experiment: "checkout",
    variant: "treatment",
  };
  const request = {
    capability: "metrics" as const,
    operation: "observeEvidence",
    data,
    ...common,
  };
  const { minimumSample: _, rules: __, ...identity } = data;
  const answer = {
    capability: "metrics",
    version: 1,
    operation: "observeEvidence",
    data: {
      ...identity,
      value: 1,
      sampleCount: 10,
      anomalies: [
        { rule: "latency", state: "clear" },
        { rule: "errors", state: "clear" },
      ],
      source: "test",
      observedAt: now,
    },
  };
  expect(interpretPlugin(request, answer, false).kind).toBe("ok");
  for (const change of [
    { experiment: "other" },
    { variant: "control" },
    { windowStart: "2026-12-11T23:58:00Z" },
    { sampleCount: 9 },
    { sampleCount: undefined },
    { anomalies: [{ rule: "latency", state: "clear" }] },
    {
      anomalies: [
        { rule: "latency", state: "clear" },
        { rule: "latency", state: "clear" },
      ],
    },
    {
      anomalies: [
        { rule: "latency", state: "clear" },
        { rule: "other", state: "clear" },
      ],
    },
    {
      anomalies: [
        { rule: "latency", state: "clear" },
        { rule: "errors", state: "unknown" },
      ],
    },
    {
      anomalies: [
        { rule: "latency", state: "clear" },
        { rule: "errors", state: "detected" },
      ],
    },
    { observedAt: "2026-12-11T23:59:58Z" },
    { observedAt: "2026-12-12T00:00:01Z" },
  ]) {
    expect(
      interpretPlugin(
        request,
        { ...answer, data: { ...answer.data, ...change } },
        false,
      ).kind,
    ).toBe("hold");
  }
  const serviceRequest = {
    ...request,
    data: { ...data, experiment: undefined, variant: undefined },
  };
  delete serviceRequest.data.experiment;
  delete serviceRequest.data.variant;
  const { experiment: ___, variant: ____, ...serviceData } = answer.data;
  expect(
    interpretPlugin(serviceRequest, { ...answer, data: serviceData }, false)
      .kind,
  ).toBe("ok");
  expect(interpretPlugin(serviceRequest, answer, false).kind).toBe("hold");
  expect(
    interpretPlugin(
      request,
      {
        ...answer,
        data: { ...identity, value: 1, source: "test", observedAt: now },
      },
      false,
    ).kind,
  ).toBe("hold");
});

test("enriched effect confirmations match every configuration and target field", () => {
  const cases = [
    {
      capability: "experiments" as const,
      operation: "configureSplit",
      data: configuration,
      changes: [
        { allocations: [40, 60] },
        { variants: ["treatment", "control"] },
        { flag: "other" },
        { treatment: "control" },
      ],
    },
    {
      capability: "flags" as const,
      operation: "setTarget",
      data: {
        flag: "checkout-flag",
        environment: "stage",
        operationId: "op",
        experiment: "checkout",
        variant: "treatment",
      },
      changes: [{ experiment: "other" }, { variant: "control" }],
    },
  ];
  for (const item of cases) {
    const request = {
      capability: item.capability,
      operation: item.operation,
      data: item.data,
      ...common,
    };
    const answer = {
      capability: item.capability,
      version: 1,
      operation: item.operation,
      data: { ...item.data, state: "applied", observedAt: now },
    };
    expect(interpretPlugin(request, answer, true).kind).toBe("ok");
    for (const change of item.changes)
      expect(
        interpretPlugin(
          request,
          { ...answer, data: { ...answer.data, ...change } },
          true,
        ),
      ).toMatchObject({
        kind: "hold",
        effectMayHaveHappened: true,
      });
  }
});

test("split assignments and target observations cannot use legacy responses", () => {
  const assignment = {
    capability: "experiments" as const,
    operation: "assignSplit",
    data: { experiment: "checkout", subject: "person" },
    ...common,
  };
  const answer = {
    capability: "experiments",
    version: 1,
    operation: "assignSplit",
    data: {
      ...configuration,
      subject: "person",
      variant: "control",
      state: "applied",
      observedAt: now,
    },
  };
  expect(interpretPlugin(assignment, answer, false).kind).toBe("ok");
  expect(
    interpretPlugin(
      assignment,
      { ...answer, data: { ...answer.data, variant: "other" } },
      false,
    ).kind,
  ).toBe("hold");
  const {
    allocations: _,
    flag: __,
    treatment: ___,
    operationId: ____,
    ...legacy
  } = answer.data;
  expect(
    interpretPlugin(assignment, { ...answer, data: legacy }, false).kind,
  ).toBe("hold");
  const target = {
    capability: "flags" as const,
    operation: "observeTarget",
    data: { flag: "checkout-flag", environment: "stage", operationId: "op" },
    ...common,
  };
  const targetAnswer = {
    capability: "flags",
    version: 1,
    operation: "observeTarget",
    data: {
      ...target.data,
      experiment: "checkout",
      variant: "treatment",
      state: "applied",
      observedAt: now,
    },
  };
  expect(interpretPlugin(target, targetAnswer, false).kind).toBe("ok");
  expect(
    interpretPlugin(
      target,
      {
        ...targetAnswer,
        data: {
          ...target.data,
          percentage: 100,
          state: "applied",
          observedAt: now,
        },
      },
      false,
    ).kind,
  ).toBe("hold");
  const end = {
    capability: "experiments" as const,
    operation: "end",
    data: { experiment: "checkout", operationId: "end" },
    ...common,
  };
  const ended = {
    capability: "experiments",
    version: 1,
    operation: "end",
    data: { ...end.data, state: "ended", observedAt: now },
  };
  expect(interpretPlugin(end, ended, true).kind).toBe("ok");
  expect(
    interpretPlugin(
      end,
      { ...ended, data: { ...ended.data, state: "unknown" } },
      true,
    ),
  ).toMatchObject({ kind: "hold", effectMayHaveHappened: true });
  expect(
    interpretPlugin(
      { ...end, operation: "observe" },
      { ...ended, operation: "observe" },
      false,
    ).kind,
  ).toBe("ok");
});

test("fake guards split configuration and marks uncertain new effects", async () => {
  let calls = 0;
  const host = createFakeCapabilityPlugins(
    {
      experiments: async () => {
        calls++;
        throw new Error("lost response");
      },
      flags: async () => {
        calls++;
        throw new Error("lost response");
      },
    },
    { now: () => now },
  );
  const split = {
    capability: "experiments" as const,
    operation: "configureSplit",
    data: configuration,
    ...common,
  };
  expect(await host.invoke(split)).toMatchObject({
    kind: "hold",
    effectMayHaveHappened: false,
  });
  expect(
    await host.invoke({
      ...split,
      experimentHistory: { kind: "known", unresolved: ["checkout"] },
    }),
  ).toMatchObject({ kind: "hold", effectMayHaveHappened: false });
  expect(calls).toBe(0);
  expect(
    await host.invoke({
      ...split,
      experimentHistory: { kind: "known", unresolved: [] },
    }),
  ).toMatchObject({ kind: "hold", effectMayHaveHappened: true });
  expect(
    await host.invoke({
      capability: "experiments",
      operation: "end",
      data: { experiment: "checkout", operationId: "end" },
      ...common,
    }),
  ).toMatchObject({ kind: "hold", effectMayHaveHappened: true });
  expect(
    await host.invoke({
      capability: "flags",
      operation: "setTarget",
      data: {
        flag: "checkout-flag",
        environment: "stage",
        operationId: "op",
        experiment: "checkout",
        variant: "treatment",
      },
      ...common,
    }),
  ).toMatchObject({ kind: "hold", effectMayHaveHappened: true });
});
