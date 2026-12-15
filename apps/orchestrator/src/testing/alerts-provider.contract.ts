import { expect, test } from "bun:test";
import { pluginConformance } from "@quatilo/contracts/testing";
import { alertOperationId } from "../domain/alert-operation.ts";
import type { CapabilityPlugins } from "../ports.ts";

const now = "2026-12-12T00:00:00.000Z";

export function alertsProviderContract(
  create: () => Promise<CapabilityPlugins>,
) {
  pluginConformance(
    {
      capability: "alerts",
      version: 1,
      operation: "send",
      data: {
        alertId: "conformance",
        operationId: "conformance",
        message: "notice",
      },
    },
    async (request) => {
      const provider = await create();
      const result = await provider.invoke({ ...request, now, maxAgeMs: 1000 });
      if (result.kind !== "ok") throw new Error("provider did not send");
      return { ...request, data: result.data };
    },
  );
  test("sends, observes, replays, and safely handles conflicts", async () => {
    const provider = await create();
    const invoke = (operation: string, data: unknown) =>
      provider.invoke({
        capability: "alerts",
        operation,
        data,
        now,
        maxAgeMs: 1000,
      });
    const data = {
      alertId: "alert",
      operationId: "operation",
      message: "notice",
    };
    const sent = await invoke("send", data);
    expect(sent.kind).toBe("ok");
    expect(await invoke("send", data)).toEqual(sent);
    expect(await invoke("send", { ...data, message: "different" })).toEqual({
      kind: "hold",
      reason: "failed",
      effectMayHaveHappened: true,
    });
    const observed = await invoke("observe", {
      alertId: data.alertId,
      operationId: data.operationId,
    });
    expect(observed.kind).toBe("ok");
    expect(
      (await invoke("observe", { alertId: "other", operationId: "missing" }))
        .kind,
    ).toBe("hold");
  });

  test("independent case-sensitive operation ids do not collide", async () => {
    const provider = await create();
    for (const operationId of ["../Op", "../op"]) {
      const result = await provider.invoke({
        capability: "alerts",
        operation: "send",
        data: { alertId: "alert", operationId, message: "notice" },
        now,
        maxAgeMs: 1000,
      });
      expect(result.kind).toBe("ok");
    }
  });

  test("a different message operation cannot observe the original send", async () => {
    const provider = await create();
    const original = alertOperationId("alert", "digest-a");
    const different = alertOperationId("alert", "digest-b");
    expect(
      (
        await provider.invoke({
          capability: "alerts",
          operation: "send",
          data: { alertId: "alert", operationId: original, message: "first" },
          now,
          maxAgeMs: 1000,
        })
      ).kind,
    ).toBe("ok");
    expect(
      (
        await provider.invoke({
          capability: "alerts",
          operation: "observe",
          data: { alertId: "alert", operationId: different },
          now,
          maxAgeMs: 1000,
        })
      ).kind,
    ).toBe("hold");
  });
}
