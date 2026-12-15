import { expect, test } from "bun:test";
import type { CapabilityPlugins } from "../ports.ts";

export function capabilityPluginsContract(
  create: () => Promise<CapabilityPlugins>,
  createConfigured: () => Promise<CapabilityPlugins>,
) {
  test("generation is non-secret, stable within a host and changes on restart", async () => {
    const first = await createConfigured();
    const generation = await first.generation();
    expect(generation).toMatch(/^[0-9a-f-]{36}$/);
    expect(await first.generation()).toBe(generation);
    expect(await (await createConfigured()).generation()).not.toBe(generation);
  });

  test("existence observations retain identity and must be fresh at return", async () => {
    const plugins = await createConfigured();
    const answer = await plugins.invoke({
      capability: "metrics",
      operation: "exists",
      data: { metric: "orders", service: "shop", environment: "stage" },
      now: "2026-12-12T00:00:00Z",
      maxAgeMs: 60000,
    });
    expect(answer).toMatchObject({
      kind: "ok",
      data: {
        metric: "orders",
        service: "shop",
        environment: "stage",
        existence: "present",
        observedAt: "2026-12-12T00:00:00Z",
      },
    });
  });

  test("an unconfigured capability is refused", async () => {
    const plugins = await create();
    expect(
      await plugins.invoke({
        capability: "metrics",
        operation: "observe",
        data: {},
        now: "2026-12-12T00:00:00Z",
        maxAgeMs: 1000,
      }),
    ).toEqual({
      kind: "refuse",
      reason: "not-configured",
      effectMayHaveHappened: false,
    });
  });
  test("a configured provider returns a validated observation", async () => {
    const plugins = await createConfigured();
    const answer = await plugins.invoke({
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
      maxAgeMs: 1000,
    });
    expect(answer.kind).toBe("ok");
  });
}
