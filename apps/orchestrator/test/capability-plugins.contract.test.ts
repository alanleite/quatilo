import { expect, test } from "bun:test";
import { capabilityPluginsContract } from "../src/testing/capability-plugins.contract.ts";
import { createFakeCapabilityPlugins } from "../src/testing/capability-plugins.fake.ts";

capabilityPluginsContract(
  async () => createFakeCapabilityPlugins(),
  async () =>
    createFakeCapabilityPlugins(
      {
        metrics: async (request) => ({
          capability: request.capability,
          version: 1,
          operation: request.operation,
          data: {
            ...(request.data as object),
            ...(request.operation === "exists"
              ? { existence: "present" }
              : { value: 1, source: "example" }),
            observedAt: "2026-12-12T00:00:00Z",
          },
        }),
      },
      { now: () => "2026-12-12T00:00:00Z" },
    ),
);

test("fake reads its clock after its handler returns", async () => {
  let now = "2026-12-12T00:00:00Z";
  const plugins = createFakeCapabilityPlugins(
    {
      metrics: async (request) => {
        now = "2026-12-12T00:00:02Z";
        return {
          capability: "metrics",
          version: 1,
          operation: request.operation,
          data: {
            ...(request.data as object),
            value: 1,
            source: "test",
            observedAt: "2026-12-12T00:00:01Z",
          },
        };
      },
    },
    { now: () => now },
  );
  expect(
    (
      await plugins.invoke({
        capability: "metrics",
        operation: "observe",
        data: {
          metric: "orders",
          service: "shop",
          environment: "stage",
          windowStart: "2026-12-11T23:59:00Z",
          windowEnd: "2026-12-12T00:00:00Z",
        },
        now: "2026-12-12T00:00:00Z",
        maxAgeMs: 30000,
      })
    ).kind,
  ).toBe("ok");
});

test("fake invalidates the generation when its effective configuration changes", async () => {
  const handlers = { metrics: async () => ({}) };
  const plugins = createFakeCapabilityPlugins(handlers);
  expect(await plugins.generation()).not.toBeNull();
  handlers.metrics = async () => ({ changed: true });
  expect(await plugins.generation()).toBeNull();
  handlers.metrics = async () => ({});
  expect(await plugins.generation()).toBeNull();
});

test("fake rejects an existence answer when its handler changes during the call", async () => {
  const handlers = {
    metrics: async (request: {
      capability: string;
      operation: string;
      data: unknown;
    }) => {
      handlers.metrics = async () => ({
        capability: "metrics",
        version: 1,
        operation: "exists",
        data: { existence: "unknown", observedAt: "2026-12-12T00:00:00Z" },
      });
      return {
        capability: request.capability,
        version: 1,
        operation: request.operation,
        data: {
          ...(request.data as object),
          existence: "present",
          observedAt: "2026-12-12T00:00:00Z",
        },
      };
    },
  };
  const plugins = createFakeCapabilityPlugins(handlers, {
    now: () => "2026-12-12T00:00:00Z",
  });
  expect(
    await plugins.invoke({
      capability: "metrics",
      operation: "exists",
      data: { metric: "orders", service: "shop", environment: "stage" },
      now: "2026-12-12T00:00:00Z",
      maxAgeMs: 60000,
    }),
  ).toMatchObject({ kind: "hold", reason: "stale" });
  expect(await plugins.generation()).toBeNull();
});

test("fake holds existence answers that are stale, future or identify another resource", async () => {
  for (const change of [
    { observedAt: "2026-12-11T23:58:59Z" },
    { observedAt: "2026-12-12T00:00:01Z" },
    { environment: "production" },
    { existence: "unknown" },
  ]) {
    const plugins = createFakeCapabilityPlugins(
      {
        metrics: async (request) => ({
          capability: request.capability,
          version: 1,
          operation: request.operation,
          data: {
            ...(request.data as object),
            existence: "present",
            observedAt: "2026-12-12T00:00:00Z",
            ...change,
          },
        }),
      },
      { now: () => "2026-12-12T00:00:00Z" },
    );
    expect(
      (
        await plugins.invoke({
          capability: "metrics",
          operation: "exists",
          data: { metric: "orders", service: "shop", environment: "stage" },
          now: "2026-12-12T00:00:00Z",
          maxAgeMs: 60000,
        })
      ).kind,
    ).toBe("hold");
  }
});
