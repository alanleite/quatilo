import { expect, test } from "bun:test";
import { canConfigureExperiment } from "../src/domain/experiment-guard.ts";
import { createFakeCapabilityPlugins } from "../src/testing/capability-plugins.fake.ts";
import { createFakeExperimentSimulator } from "../src/testing/experiment-simulator.fake.ts";

test("unknown history and unresolved effects hold configuration", () => {
  expect(canConfigureExperiment({ kind: "unknown" }, "checkout")).toBe(false);
  expect(
    canConfigureExperiment(
      { kind: "known", unresolved: ["checkout"] },
      "checkout",
    ),
  ).toBe(false);
  expect(
    canConfigureExperiment({ kind: "known", unresolved: [] }, "checkout"),
  ).toBe(true);
});

test("the host holds a configuration before dispatch when history is unknown", async () => {
  let called = false;
  const host = createFakeCapabilityPlugins({
    experiments: async () => {
      called = true;
      return {};
    },
  });
  const result = await host.invoke({
    capability: "experiments",
    operation: "configure",
    data: {
      experiment: "checkout",
      operationId: "new",
      variants: ["control", "candidate"],
    },
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
  });
  expect(result.kind).toBe("hold");
  expect(called).toBe(false);
  const replacement = await host.invoke({
    capability: "experiments",
    operation: "configure",
    data: {
      experiment: "checkout",
      operationId: "different-id",
      variants: ["other", "variant"],
    },
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
    experimentHistory: { kind: "known", unresolved: ["checkout"] },
  });
  expect(replacement.kind).toBe("hold");
  expect(called).toBe(false);
});

test("experiment failures and unknown or invalid signals never succeed", async () => {
  const invocation = {
    capability: "experiments" as const,
    operation: "assign",
    data: {
      experiment: "checkout",
      subject: "person",
      variants: ["control", "candidate"],
    },
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
  };
  const envelope = {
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
  const cases = [
    [undefined, "invalid-response"],
    [{}, "invalid-response"],
    [{ ...envelope, data: { ...envelope.data, state: "unknown" } }, "unknown"],
    [
      {
        ...envelope,
        data: { ...envelope.data, observedAt: "2026-12-11T23:59:58Z" },
      },
      "stale",
    ],
    [
      {
        ...envelope,
        data: { ...envelope.data, observedAt: "2026-12-12T00:00:01Z" },
      },
      "stale",
    ],
  ] as const;
  for (const [value, reason] of cases) {
    const host = createFakeCapabilityPlugins(
      { experiments: async () => value },
      { now: () => invocation.now },
    );
    expect(await host.invoke(invocation)).toMatchObject({
      kind: "hold",
      reason,
    });
  }
  const healthy = createFakeCapabilityPlugins(
    { experiments: async () => envelope },
    { now: () => invocation.now },
  );
  expect((await healthy.invoke(invocation)).kind).toBe("ok");
  const throwing = createFakeCapabilityPlugins({
    experiments: async () => {
      throw new Error("test failure");
    },
  });
  expect((await throwing.invoke(invocation)).kind).toBe("hold");
});

test("a lost configure response holds a replacement until observation", async () => {
  const provider = createFakeExperimentSimulator();
  const now = "2026-12-12T00:00:00Z";
  const first = {
    operation: "configure" as const,
    experiment: "checkout",
    operationId: "first",
    variants: ["control", "candidate"],
  };
  await provider.invoke(first, now);
  const host = createFakeCapabilityPlugins(
    {
      experiments: async (request) => {
        const data = await provider.invoke(
          {
            operation: request.operation as "observe",
            ...(request.data as { experiment: string; operationId: string }),
          },
          now,
        );
        return {
          capability: "experiments",
          version: 1,
          operation: request.operation,
          data,
        };
      },
    },
    { now: () => now },
  );
  const common = {
    capability: "experiments" as const,
    now,
    maxAgeMs: 1000,
  };
  expect(
    (
      await host.invoke({
        ...common,
        operation: "configure",
        data: {
          experiment: "checkout",
          operationId: "replacement",
          variants: first.variants,
        },
        experimentHistory: { kind: "known", unresolved: ["checkout"] },
      })
    ).kind,
  ).toBe("hold");
  expect(
    (
      await host.invoke({
        ...common,
        operation: "observe",
        data: { experiment: "checkout", operationId: "first" },
      })
    ).kind,
  ).toBe("ok");
});
