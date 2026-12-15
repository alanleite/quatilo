import { describe, expect, test } from "bun:test";
import { harness, makeRequest } from "./harness.ts";

const model = "claude-agent/sonnet";

describe("external model preparation", () => {
  test("waits for the integration and exact model before sending", async () => {
    const h = harness({ request: makeRequest({ session: { model } }) });
    h.agent.external(["pending", "connected"], ["pending", "ready"]);
    await h.run();
    expect(h.agent.calls().slice(0, 6)).toEqual([
      "connect:claude-agent",
      "connect:claude-agent",
      `model:${model}`,
      `model:${model}`,
      `create:${model}#`,
      "send",
    ]);
  });

  test("does not repeat a connection whose outcome is unknown", async () => {
    const h = harness({ request: makeRequest({ session: { model } }) });
    h.agent.external(["unknown"], ["pending", "ready"]);
    await h.run();
    expect(
      h.agent.calls().filter((call) => call === "connect:claude-agent"),
    ).toHaveLength(1);
    expect(h.agent.sends()).toBe(1);
  });

  test("fails safely when the integration is refused", async () => {
    const h = harness({ request: makeRequest({ session: { model } }) });
    h.agent.external(["failed"], []);
    await h.run();
    expect(h.result().diagnostic).toBe("integration-unavailable");
    expect(h.agent.sends()).toBe(0);
  });

  test("fails safely when the model never appears", async () => {
    const h = harness({
      request: makeRequest({ session: { model, timeoutSeconds: 1 } }),
    });
    await h.run((ports) => ({
      ...ports,
      agentSession: {
        ...ports.agentSession,
        externalModel: async () => "pending",
      },
    }));
    expect(h.result().diagnostic).toBe("timeout");
    expect(h.agent.sends()).toBe(0);
  });

  test("discovery can take longer than the unreachable grace", async () => {
    const h = harness({
      request: makeRequest({ session: { model, timeoutSeconds: 20 } }),
      config: { unreachableGraceSeconds: 1 },
    });
    h.agent.external(["connected"], [...Array(12).fill("pending"), "ready"]);
    await h.run();
    expect(h.agent.sends()).toBe(1);
  });

  test.each(["exit", "oom"] as const)(
    "a container %s during preparation stops immediately",
    async (kind) => {
      const h = harness({ request: makeRequest({ session: { model } }) });
      await h.run((ports) => ({
        ...ports,
        agentSession: {
          ...ports.agentSession,
          connectExternal: async () => {
            if (kind === "exit") h.containers.exit(h.container);
            else h.containers.oomKillInside(h.container);
            return "pending";
          },
        },
      }));
      expect(h.result().diagnostic).toBe(
        kind === "exit" ? "container-failed" : "out-of-memory",
      );
      expect(h.agent.sends()).toBe(0);
    },
  );

  test.each(["cancel", "timeout"] as const)(
    "%s during preparation sends no instructions",
    async (end) => {
      const h = harness({
        request: makeRequest({ session: { model, timeoutSeconds: 20 } }),
      });
      await h.run((ports) => ({
        ...ports,
        agentSession: {
          ...ports.agentSession,
          connectExternal: async () => {
            if (end === "cancel") h.cancel();
            else h.clock.advance(21_000);
            return "connected";
          },
        },
      }));
      expect(h.result().diagnostic).toBe(
        end === "cancel" ? "cancelled" : "timeout",
      );
      expect(h.agent.sends()).toBe(0);
    },
  );

  test("cancellation aborts a pending connection without sending", async () => {
    const h = harness({ request: makeRequest({ session: { model } }) });
    await h.run((ports) => ({
      ...ports,
      agentSession: {
        ...ports.agentSession,
        connectExternal: async (_connection, _provider, _timeout, signal) =>
          new Promise((resolve) => {
            signal.addEventListener("abort", () => resolve("pending"), {
              once: true,
            });
            h.cancel();
          }),
      },
    }));
    expect(h.result().diagnostic).toBe("cancelled");
    expect(h.agent.sends()).toBe(0);
  });

  test("reuses the connection for an external fallback", async () => {
    const fallback = "claude-agent/opus";
    const h = harness({
      request: makeRequest({
        session: { model, fallback: { model: fallback } },
      }),
      failures: {
        [model]: {
          mode: "fail",
          error: {
            type: "provider.auth",
            status: 401,
            message: "refused",
            retryAfterMs: null,
          },
        },
      },
    });
    await h.run();
    expect(
      h.agent.calls().filter((call) => call === "connect:claude-agent"),
    ).toHaveLength(1);
    expect(h.agent.calls()).toContain(`model:${fallback}`);
    expect(h.agent.calls()).toContain(`switch:${fallback}#`);
    expect(h.agent.calls()).toContain("resume");
  });

  test("a refused fallback integration reports its own diagnostic", async () => {
    const primary = "openrouter/example";
    const h = harness({
      request: makeRequest({
        session: { model: primary, fallback: { model } },
      }),
      failures: {
        [primary]: {
          mode: "fail",
          error: {
            type: "provider.auth",
            status: 401,
            message: "refused",
            retryAfterMs: null,
          },
        },
      },
    });
    h.agent.external(["failed"], []);
    await h.run();
    expect(h.result().diagnostic).toBe("integration-unavailable");
    expect(h.agent.calls()).not.toContain("resume");
  });

  test.each(["cancel", "timeout"] as const)(
    "%s during fallback discovery never resumes",
    async (end) => {
      const primary = "openrouter/example";
      const h = harness({
        request: makeRequest({
          session: { model: primary, fallback: { model }, timeoutSeconds: 20 },
        }),
        failures: {
          [primary]: {
            mode: "fail",
            error: {
              type: "provider.auth",
              status: 401,
              message: "refused",
              retryAfterMs: null,
            },
          },
        },
      });
      await h.run((ports) => ({
        ...ports,
        agentSession: {
          ...ports.agentSession,
          externalModel: async () => {
            if (end === "cancel") h.cancel();
            else h.clock.advance(21_000);
            return "pending";
          },
        },
      }));
      expect(h.result().diagnostic).toBe(
        end === "cancel" ? "cancelled" : "timeout",
      );
      expect(h.agent.calls()).not.toContain("resume");
      expect(h.agent.calls()).not.toContain(`switch:${model}#`);
    },
  );
});
