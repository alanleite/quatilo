import { createFakeAlertsProvider } from "../src/testing/alerts-provider.fake.ts";
import { createFakeCapabilityPlugins } from "../src/testing/capability-plugins.fake.ts";
import { alertsProviderContract } from "../src/testing/alerts-provider.contract.ts";
import { expect, test } from "bun:test";

alertsProviderContract(async () =>
  createFakeCapabilityPlugins(
    {
      alerts: createFakeAlertsProvider("2026-12-12T00:00:00.000Z"),
    },
    { now: () => "2026-12-12T00:00:00.000Z" },
  ),
);

test("errors and invalid, absent, unknown, stale or future signals never succeed", async () => {
  const data = { alertId: "a", operationId: "o", message: "notice" };
  const now = "2026-12-12T00:00:00.000Z";
  const request = {
    capability: "alerts" as const,
    operation: "send",
    data,
    now,
    maxAgeMs: 1000,
  };
  for (const response of [
    null,
    {},
    { alertId: "a", operationId: "o", state: "unknown", observedAt: now },
    { alertId: "a", operationId: "o", state: "failed", observedAt: now },
    { alertId: "a", operationId: "o", state: "pending", observedAt: now },
    {
      alertId: "a",
      operationId: "o",
      state: "sent",
      observedAt: "2026-12-11T23:59:58.000Z",
    },
    {
      alertId: "a",
      operationId: "o",
      state: "sent",
      observedAt: "2026-12-12T00:00:01.000Z",
    },
    { alertId: "wrong", operationId: "o", state: "sent", observedAt: now },
  ]) {
    const provider = createFakeCapabilityPlugins(
      {
        alerts: async () => ({
          capability: "alerts",
          version: 1,
          operation: "send",
          data: response,
        }),
      },
      { now: () => now },
    );
    expect((await provider.invoke(request)).kind).toBe("hold");
  }
  const failing = createFakeCapabilityPlugins({
    alerts: async () => {
      throw new Error("failure");
    },
  });
  expect((await failing.invoke(request)).kind).toBe("hold");
});

test("the freshness boundary includes the exact maximum age", async () => {
  const now = "2026-12-12T00:00:00.000Z";
  const provider = createFakeCapabilityPlugins(
    {
      alerts: async () => ({
        capability: "alerts",
        version: 1,
        operation: "observe",
        data: {
          alertId: "a",
          operationId: "o",
          state: "sent",
          observedAt: "2026-12-11T23:59:59.000Z",
        },
      }),
    },
    { now: () => now },
  );
  const request = {
    capability: "alerts" as const,
    operation: "observe",
    data: { alertId: "a", operationId: "o" },
    now,
    maxAgeMs: 1000,
  };
  expect((await provider.invoke(request)).kind).toBe("ok");
  expect((await provider.invoke({ ...request, maxAgeMs: 999 })).kind).toBe(
    "hold",
  );
});
