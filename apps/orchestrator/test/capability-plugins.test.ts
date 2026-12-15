import { expect, test } from "bun:test";
import { capabilityRequests } from "@quatilo/contracts";
import {
  interpretPlugin,
  pluginRegistry,
} from "../src/domain/capability-plugins.ts";

const request = {
  capability: "flags" as const,
  operation: "set",
  data: {
    flag: "checkout",
    environment: "stage",
    percentage: 100,
    operationId: "op",
  },
  now: "2026-12-12T00:00:00Z",
  maxAgeMs: 1000,
};
const response = {
  capability: "flags",
  version: 1,
  operation: "set",
  data: {
    ...request.data,
    state: "applied",
    observedAt: "2026-12-12T00:00:00Z",
  },
};

test("only a matching, fresh observation can report an effect", () => {
  expect(interpretPlugin(request, response, true).kind).toBe("ok");
  expect(
    interpretPlugin(
      request,
      { ...response, data: { ...response.data, percentage: 0 } },
      true,
    ).kind,
  ).toBe("hold");
  expect(
    interpretPlugin(
      request,
      { ...response, data: { ...response.data, flag: "other" } },
      true,
    ).kind,
  ).toBe("hold");
  expect(
    interpretPlugin(
      request,
      { ...response, data: { ...response.data, state: "unknown" } },
      true,
    ).kind,
  ).toBe("hold");
  expect(
    interpretPlugin({ ...request, now: "2026-12-12T00:01:00Z" }, response, true)
      .kind,
  ).toBe("hold");
  expect(interpretPlugin(request, {}, true).kind).toBe("hold");
  expect(
    interpretPlugin(
      request,
      { ...response, data: { ...response.data, environment: "prod" } },
      true,
    ).kind,
  ).toBe("hold");
  expect(
    interpretPlugin(
      request,
      { ...response, data: { ...response.data, extra: true } },
      true,
    ).kind,
  ).toBe("hold");
});

test("an assignment must match the known ordered configuration and its variants", () => {
  const invocation = {
    capability: "experiments" as const,
    operation: "assign",
    data: {
      experiment: "checkout",
      subject: "subject",
      variants: ["control", "candidate"],
    },
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
  };
  const answer = {
    capability: "experiments",
    version: 1,
    operation: "assign",
    data: {
      ...invocation.data,
      variant: "control",
      state: "applied",
      observedAt: invocation.now,
    },
  };
  expect(interpretPlugin(invocation, answer, false).kind).toBe("ok");
  expect(
    interpretPlugin(
      { ...invocation, now: "2026-12-12T00:00:01Z" },
      answer,
      false,
    ).kind,
  ).toBe("ok");
  expect(
    interpretPlugin(
      { ...invocation, now: "2026-12-12T00:00:01.001Z" },
      answer,
      false,
    ).kind,
  ).toBe("hold");
  expect(
    interpretPlugin(
      invocation,
      { ...answer, data: { ...answer.data, variant: "other" } },
      false,
    ).kind,
  ).toBe("hold");
  expect(
    interpretPlugin(
      invocation,
      {
        ...answer,
        data: { ...answer.data, variants: ["candidate", "control"] },
      },
      false,
    ).kind,
  ).toBe("hold");
  expect(
    capabilityRequests.experiments.assign.safeParse({
      ...invocation.data,
      variants: ["control", "control"],
    }).success,
  ).toBe(false);
});

test("registry rejects duplicate capabilities and reserved variables", () => {
  const entry = {
    capability: "flags",
    package: "example-plugin",
    version: 1,
    variables: [],
    timeoutMs: 100,
  };
  expect(
    pluginRegistry.safeParse({ version: 1, plugins: [entry, entry] }).success,
  ).toBe(false);
  expect(
    pluginRegistry.safeParse({
      version: 1,
      plugins: [{ ...entry, variables: ["DATABASE_URL"] }],
    }).success,
  ).toBe(false);
  expect(
    pluginRegistry.safeParse({
      version: 1,
      plugins: [{ ...entry, timeoutMs: 0 }],
    }).success,
  ).toBe(false);
});

test("all five capability requests reject missing required fields", () => {
  for (const operations of Object.values(capabilityRequests))
    for (const schema of Object.values(operations))
      expect(schema.safeParse({}).success).toBe(false);
});

test("each capability refuses a fresh observation for a different target", () => {
  const common = { now: "2026-12-12T00:00:00Z", maxAgeMs: 1000 };
  const cases = [
    {
      capability: "deploy" as const,
      operation: "observe",
      input: {
        service: "a",
        environment: "stage",
        version: "v1",
        operationId: "op",
      },
      output: {
        service: "b",
        environment: "stage",
        version: "v1",
        operationId: "op",
        state: "applied",
      },
    },
    {
      capability: "flags" as const,
      operation: "observe",
      input: { flag: "a", environment: "stage", operationId: "op" },
      output: {
        flag: "b",
        environment: "stage",
        operationId: "op",
        percentage: 10,
        state: "applied",
      },
    },
    {
      capability: "experiments" as const,
      operation: "observe",
      input: { experiment: "a", operationId: "op" },
      output: {
        experiment: "b",
        operationId: "op",
        variants: ["control", "test"],
        state: "applied",
      },
    },
    {
      capability: "metrics" as const,
      operation: "observe",
      input: {
        metric: "a",
        service: "s",
        environment: "stage",
        windowStart: "2026-12-11T23:59:00Z",
        windowEnd: "2026-12-12T00:00:00Z",
      },
      output: {
        metric: "b",
        service: "s",
        environment: "stage",
        windowStart: "2026-12-11T23:59:00Z",
        windowEnd: "2026-12-12T00:00:00Z",
        value: 1,
        source: "test",
      },
    },
    {
      capability: "alerts" as const,
      operation: "observe",
      input: { alertId: "a", operationId: "op" },
      output: { alertId: "b", operationId: "op", state: "sent" },
    },
  ];
  for (const item of cases) {
    const result = interpretPlugin(
      {
        capability: item.capability,
        operation: item.operation,
        data: item.input,
        ...common,
      },
      {
        capability: item.capability,
        version: 1,
        operation: item.operation,
        data: { ...item.output, observedAt: common.now },
      },
      false,
    );
    expect(result.kind).toBe("hold");
  }
  const metric = cases[3];
  if (metric) {
    const result = interpretPlugin(
      {
        capability: "metrics",
        operation: "observe",
        data: metric.input,
        ...common,
      },
      {
        capability: "metrics",
        version: 1,
        operation: "observe",
        data: {
          ...metric.output,
          metric: "a",
          windowEnd: "2026-12-11T23:58:00Z",
          observedAt: common.now,
        },
      },
      false,
    );
    expect(result.kind).toBe("hold");
  }
});
