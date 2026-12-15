// A session the provider fails moves to the fallback within its attempt
// (specs/018-workspace-models, US2 to US4, FR-010 to FR-015, CI-001 to CI-004).
import { describe, expect, test } from "bun:test";
import type { ProviderError } from "../../src/domain/provider.ts";
import { resumeText } from "../../src/domain/provider.ts";
import { harness, makeRequest, writesOutput } from "./harness.ts";

const primary = "opencode-go/glm-5.4";
const fallback = "openrouter/anthropic/claude-haiku-5.5";

const error = (
  type: string,
  extra: Partial<ProviderError> = {},
): ProviderError => ({
  type,
  status: null,
  message: "refused",
  retryAfterMs: null,
  ...extra,
});

const request = (
  session: Partial<ReturnType<typeof makeRequest>["session"]> = {},
) =>
  makeRequest({
    session: {
      model: primary,
      thinking: "high",
      fallback: { model: fallback, thinking: "low" },
      ...session,
    },
  });

const fails = (type: string, extra: Partial<ProviderError> = {}) => ({
  [primary]: { error: error(type, extra), mode: "fail" as const },
});

const goLimit = error("provider.go-limit", {
  status: 429,
  message:
    "OpenCode Go weekly usage limit reached. Switch to a free model, or turn on Extra Usage on the Go page in OpenCode Console to keep going.",
  retryAfterMs: 421601000,
});

describe("a provider signal moves the session to the fallback (US2)", () => {
  test("the observed OpenCode Go weekly limit switches once within the attempt", async () => {
    const h = harness({
      request: request(),
      failures: { [primary]: { error: goLimit, mode: "fail" } },
    });
    writesOutput(h, 6);
    await h.run();
    expect(h.result()).toMatchObject({
      outcome: "succeeded",
      attempt: 1,
      ran: { model: fallback, thinking: "low", fallback: "usage-limit" },
    });
    expect(h.agent.calls()).toEqual([
      `create:${primary}#high`,
      "send",
      `switch:${fallback}#low`,
      "resume",
    ]);
    expect(h.eventsOf("run.model-fallback")).toEqual([
      expect.objectContaining({
        reason: "usage-limit",
        error: {
          type: goLimit.type,
          status: goLimit.status,
          message: goLimit.message,
        },
      }),
    ]);
  });

  test.each(["cancel", "timeout"] as const)(
    "%s while creating the main session keeps what ran",
    async (kind) => {
      const h = harness({ request: request({ timeoutSeconds: 20 }) });
      await h.run((ports) => ({
        ...ports,
        agentSession: {
          ...ports.agentSession,
          create: async (connection, input) => {
            const result = await ports.agentSession.create(connection, input);
            if (kind === "cancel") h.cancel();
            else h.clock.advance(21_000);
            return result;
          },
        },
      }));
      expect(h.result().ran).toEqual({
        model: primary,
        thinking: "high",
        fallback: null,
      });
      expect(h.result().diagnostic).toBe(
        kind === "timeout" ? "timeout" : "cancelled",
      );
    },
  );

  test.each(["primary", "fallback"] as const)(
    "a provider signal read after the deadline on %s is a timeout",
    async (when) => {
      const h = harness({
        request: request(
          when === "primary"
            ? { timeoutSeconds: 20, fallback: undefined }
            : { timeoutSeconds: 20 },
        ),
        failures: {
          ...fails("provider.auth"),
          ...(when === "fallback"
            ? {
                [fallback]: {
                  error: error("provider.auth"),
                  mode: "fail" as const,
                },
              }
            : {}),
        },
      });
      h.onSnapshot(() => {
        if (h.agent.calls().includes(when === "primary" ? "send" : "resume"))
          h.clock.advance(21_000);
      });
      await h.run();
      expect(h.result().diagnostic).toBe("timeout");
      expect(h.result().ran?.model).toBe(
        when === "primary" ? primary : fallback,
      );
    },
  );

  test("a switch resets the finished-snapshot settling window", async () => {
    const h = harness({ request: request() });
    h.onSnapshot((call) => {
      if (call === 2) h.agent.failMain(h.mainId(), error("provider.auth"));
    });
    await h.run();
    expect(h.result().ran?.model).toBe(fallback);
    const times = h.snapshotTimes();
    expect(times.length).toBeGreaterThanOrEqual(5);
    expect((times.at(-1) ?? 0) - (times[2] ?? 0)).toBeGreaterThanOrEqual(500);
  });

  test.each([
    ["provider.auth", 401, "credential-refused"],
    ["provider.quota", 429, "usage-limit"],
    ["provider.rate-limit", 429, "rate-limit"],
    ["provider.internal", 503, "provider-unavailable"],
    ["provider.transport", null, "provider-unavailable"],
  ] as const)(
    "%s: succeeded on the fallback in one attempt",
    async (type, status, reason) => {
      const h = harness({
        request: request(),
        failures: fails(type, {
          status,
          message: "You have reached your limit",
        }),
      });
      writesOutput(h, 6);
      await h.run();
      const result = h.result();
      expect(result.outcome).toBe("succeeded");
      expect(result.attempt).toBe(1);
      expect(result.ran).toEqual({
        model: fallback,
        thinking: "low",
        fallback: reason,
      });
      expect(h.agent.calls()).toEqual([
        `create:${primary}#high`,
        "send",
        `switch:${fallback}#low`,
        "resume",
      ]);
      expect(h.eventsOf("run.model-fallback")).toEqual([
        expect.objectContaining({
          from: { model: primary, thinking: "high" },
          to: { model: fallback, thinking: "low" },
          reason,
          error: { type, status, message: "You have reached your limit" },
        }),
      ]);
      // The switch comes before the result, and once.
      const types = h.eventTypes();
      expect(types.indexOf("run.model-fallback")).toBeLessThan(
        types.indexOf("run.finished"),
      );
      expect(h.agent.modelOf(h.mainId())).toEqual({
        model: fallback,
        thinking: "low",
      });
    },
  );

  test("the resume message is the fixed text, sent once with an id the Runner chose", async () => {
    const h = harness({ request: request(), failures: fails("provider.auth") });
    await h.run();
    expect(h.agent.resumes()).toBe(1);
    const evidence = await h.evidence();
    const messages = evidence.sessions[0]?.messages as {
      role: string;
      text: string;
      id: string;
    }[];
    const resumed = messages.filter((m) => m.role === "synthetic");
    expect(resumed).toHaveLength(1);
    expect(resumed[0]?.text).toBe(resumeText);
    expect(resumed[0]?.id).toMatch(/^msg_/);
  });

  test("a call waiting 30 seconds or more is interrupted, then switched, then resumed", async () => {
    const h = harness({
      request: request(),
      failures: {
        [primary]: {
          error: error("provider.rate-limit", {
            status: 429,
            retryAfterMs: 896_000,
          }),
          mode: "wait",
        },
      },
    });
    await h.run();
    expect(h.result().outcome).toBe("succeeded");
    expect(h.result().ran?.fallback).toBe("rate-limit");
    expect(h.agent.calls()).toEqual([
      `create:${primary}#high`,
      "send",
      "interrupt",
      `switch:${fallback}#low`,
      "resume",
    ]);
  });

  test("a call waiting less than 30 seconds is left to OpenCode's retries", async () => {
    const h = harness({
      request: request({ timeoutSeconds: 20 }),
      failures: {
        [primary]: {
          error: error("provider.rate-limit", { retryAfterMs: 29_999 }),
          mode: "wait",
        },
      },
    });
    await h.run();
    expect(h.result().diagnostic).toBe("timeout");
    expect(h.agent.calls()).not.toContain("interrupt");
    expect(h.eventsOf("run.model-fallback")).toEqual([]);
  });

  test("after the resume, the primary's failure and the interrupt are never read as the fallback's", async () => {
    const h = harness({
      request: request(),
      failures: {
        [primary]: {
          error: error("provider.rate-limit", { retryAfterMs: 60_000 }),
          mode: "wait",
        },
      },
    });
    h.agent.lagAfterResume(3);
    await h.run();
    expect(h.result().outcome).toBe("succeeded");
    // Every snapshot after the switch reads from the resume message on.
    const sinces = h.agent.sinces();
    const resumeAt = sinces.findIndex((s) => s !== null);
    expect(resumeAt).toBeGreaterThan(0);
    expect(new Set(sinces.slice(resumeAt)).size).toBe(1);
  });

  test("a key-like run in the provider's message is masked in the fact", async () => {
    const h = harness({
      request: request(),
      failures: fails("provider.auth", {
        message:
          "Incorrect API key provided: sk-or-v1-abcdefghijklmnopqrstuvwxyz0123",
      }),
    });
    await h.run();
    expect(h.eventsOf("run.model-fallback")[0]?.error.message).toBe(
      "Incorrect API key provided: …",
    );
  });
});

describe("no fallback for an error that is not the provider's (CI-001)", () => {
  test.each([
    "provider.invalid-request",
    "provider.invalid-output",
    "provider.no-route",
    "tool.failed",
    "unknown",
  ])("%s ends session-error with no switch", async (type) => {
    const h = harness({ request: request(), failures: fails(type) });
    await h.run();
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "session-error",
    });
    expect(h.result().ran).toEqual({
      model: primary,
      thinking: "high",
      fallback: null,
    });
    expect(h.agent.calls()).toEqual([`create:${primary}#high`, "send"]);
    expect(h.eventsOf("run.model-fallback")).toEqual([]);
  });

  test("a main session that failed with no error recorded ends session-error", async () => {
    const h = harness({ request: request() });
    h.onSnapshot((call) => {
      if (call === 1) h.agent.failMain(h.mainId());
    });
    await h.run();
    expect(h.result().diagnostic).toBe("session-error");
    expect(h.agent.calls()).not.toContain("resume");
  });
});

describe("when there is no fallback left (US3)", () => {
  test("the observed usage limit without a fallback ends provider-failed", async () => {
    const h = harness({
      request: request({ fallback: undefined }),
      failures: { [primary]: { error: goLimit, mode: "fail" } },
    });
    await h.run();
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "provider-failed",
    });
    expect(h.eventsOf("run.model-fallback")).toEqual([]);
  });

  test("a provider failure after the observed usage limit ends without another switch", async () => {
    const h = harness({
      request: request(),
      failures: {
        [primary]: { error: goLimit, mode: "fail" },
        [fallback]: { error: goLimit, mode: "fail" },
      },
    });
    await h.run();
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "provider-failed",
      ran: { model: fallback, thinking: "low", fallback: "usage-limit" },
    });
    expect(h.eventsOf("run.model-fallback")).toHaveLength(1);
  });

  test("the fallback fails too: provider-failed, one switch, ran names the fallback (CI-002)", async () => {
    const h = harness({
      request: request(),
      failures: {
        ...fails("provider.quota"),
        [fallback]: { error: error("provider.auth"), mode: "fail" },
      },
    });
    await h.run();
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "provider-failed",
    });
    expect(h.result().ran).toEqual({
      model: fallback,
      thinking: "low",
      fallback: "usage-limit",
    });
    expect(h.agent.calls().filter((c) => c.startsWith("switch"))).toHaveLength(
      1,
    );
    expect(h.agent.resumes()).toBe(1);
    expect(h.eventsOf("run.stopping")).toEqual([
      expect.objectContaining({ reason: "provider-failed" }),
    ]);
  });

  test("a request without a fallback: provider-failed at the first signal", async () => {
    const h = harness({
      request: request({ fallback: undefined }),
      failures: fails("provider.auth"),
    });
    await h.run();
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "provider-failed",
    });
    expect(h.result().ran).toEqual({
      model: primary,
      thinking: "high",
      fallback: null,
    });
    expect(h.agent.calls()).toEqual([`create:${primary}#high`, "send"]);
  });

  test("a fallback equal to the primary: provider-failed with no switch", async () => {
    const h = harness({
      request: request({ fallback: { model: primary, thinking: "high" } }),
      failures: fails("provider.auth"),
    });
    await h.run();
    expect(h.result().diagnostic).toBe("provider-failed");
    expect(h.agent.calls()).not.toContain(`switch:${primary}#high`);
  });

  test.each(["interrupt", "switch"] as const)(
    "a refused %s ends provider-failed with nothing sent",
    async (call) => {
      const h = harness({
        request: request(),
        failures: {
          [primary]: {
            error: error("provider.internal", { retryAfterMs: 120_000 }),
            mode: "wait",
          },
        },
      });
      h.agent.refuseNext(call);
      await h.run();
      expect(h.result().diagnostic).toBe("provider-failed");
      expect(h.agent.resumes()).toBe(0);
    },
  );

  test("a resume proven not to arrive twice ends provider-failed", async () => {
    const h = harness({ request: request(), failures: fails("provider.auth") });
    const base = h.ports.agentSession;
    let resumes = 0;
    await h.run((ports) => ({
      ...ports,
      agentSession: {
        ...base,
        resume: async () => {
          resumes += 1;
          return { kind: "send-failed", arrivalUnknown: false };
        },
      },
    }));
    expect(h.result().diagnostic).toBe("provider-failed");
    expect(resumes).toBe(2);
  });

  test("a new attempt's session starts on the primary", async () => {
    const h = harness({
      request: { ...request(), attempt: 2 },
      failures: fails("provider.quota"),
    });
    await h.run();
    expect(h.agent.calls()[0]).toBe(`create:${primary}#high`);
  });
});

describe("the resume message is never added twice (CI-003)", () => {
  test("a resume whose arrival is unknown is read, not sent again", async () => {
    const h = harness({ request: request(), failures: fails("provider.auth") });
    h.agent.failNextResume(true, true);
    await h.run();
    expect(h.agent.resumes()).toBe(1);
    expect(h.result().outcome).toBe("succeeded");
  });

  test("a resume proven not to arrive is sent again with the same id", async () => {
    const h = harness({ request: request(), failures: fails("provider.auth") });
    h.agent.failNextResume(false, false);
    await h.run();
    expect(h.agent.resumes()).toBe(2);
    const evidence = await h.evidence();
    const messages = evidence.sessions[0]?.messages as { role: string }[];
    expect(messages.filter((m) => m.role === "synthetic")).toHaveLength(1);
    expect(h.result().outcome).toBe("succeeded");
  });

  test("a resume that cannot be proven either way makes the run lost", async () => {
    const h = harness({ request: request(), failures: fails("provider.auth") });
    const base = h.ports.agentSession;
    let resumes = 0;
    await h.run((ports) => ({
      ...ports,
      agentSession: {
        ...base,
        resume: async () => {
          resumes += 1;
          return { kind: "send-failed", arrivalUnknown: true };
        },
        arrival: async (c, sessionId, messageId) =>
          resumes > 0 ? "unknown" : base.arrival(c, sessionId, messageId),
      },
    }));
    expect(h.result()).toMatchObject({
      outcome: "lost",
      diagnostic: "prompt-unconfirmed",
    });
    expect(resumes).toBe(1);
  });

  test("a resume arrival read past both timeout and grace stops as a timeout", async () => {
    const h = harness({
      request: request({ timeoutSeconds: 20 }),
      failures: fails("provider.auth"),
    });
    const base = h.ports.agentSession;
    let resuming = false;
    await h.run((ports) => ({
      ...ports,
      agentSession: {
        ...base,
        resume: async () => {
          resuming = true;
          return { kind: "send-failed", arrivalUnknown: true };
        },
        arrival: async (c, sessionId, messageId) => {
          if (!resuming) return base.arrival(c, sessionId, messageId);
          h.clock.advance(120_000);
          return "unknown";
        },
      },
    }));
    expect(h.result().diagnostic).toBe("timeout");
    expect(h.eventsOf("run.stopping")).toEqual([
      expect.objectContaining({ reason: "timeout" }),
    ]);
  });
});

describe("a cancel or the timeout during the switch sends nothing", () => {
  test("a cancel met during the switch ends cancelled with no resume", async () => {
    const h = harness({ request: request(), failures: fails("provider.auth") });
    const base = h.ports.agentSession;
    await h.run((ports) => ({
      ...ports,
      agentSession: {
        ...base,
        switchModel: async (c, s, m) => {
          const switched = await base.switchModel(c, s, m);
          h.cancel();
          return switched;
        },
      },
    }));
    expect(h.result()).toMatchObject({
      outcome: "interrupted",
      diagnostic: "cancelled",
    });
    expect(h.agent.resumes()).toBe(0);
    // The switch happened: it is recorded, and ran names the fallback.
    expect(h.eventsOf("run.model-fallback")).toHaveLength(1);
    expect(h.result().ran?.model).toBe(fallback);
  });

  test("the timeout met during the switch ends timeout with no resume", async () => {
    const h = harness({
      request: request({ timeoutSeconds: 60 }),
      failures: fails("provider.auth"),
    });
    const base = h.ports.agentSession;
    await h.run((ports) => ({
      ...ports,
      agentSession: {
        ...base,
        switchModel: async (c, s, m) => {
          const switched = await base.switchModel(c, s, m);
          h.clock.advance(61_000);
          return switched;
        },
      },
    }));
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "timeout",
    });
    expect(h.agent.resumes()).toBe(0);
    expect(h.eventsOf("run.model-fallback")).toHaveLength(1);
    expect(h.result().ran?.fallback).toBe("credential-refused");
  });

  test("a resend refused after the deadline ends timeout, not provider-failed", async () => {
    const h = harness({
      request: request({ timeoutSeconds: 60 }),
      failures: fails("provider.auth"),
    });
    const base = h.ports.agentSession;
    let resumes = 0;
    await h.run((ports) => ({
      ...ports,
      agentSession: {
        ...base,
        resume: async () => {
          resumes += 1;
          if (resumes === 2) h.clock.advance(61_000);
          return { kind: "send-failed", arrivalUnknown: false };
        },
      },
    }));
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "timeout",
    });
    expect(resumes).toBe(2);
  });
});

describe("the timeout or a cancel during a refused switch wins", () => {
  test.each(["interrupt", "switch"] as const)(
    "a refused %s answered after the deadline ends timeout, not provider-failed",
    async (call) => {
      const h = harness({
        request: request({ timeoutSeconds: 60 }),
        failures: {
          [primary]: {
            error: error("provider.internal", { retryAfterMs: 120_000 }),
            mode: "wait",
          },
        },
      });
      const base = h.ports.agentSession;
      await h.run((ports) => ({
        ...ports,
        agentSession: {
          ...base,
          interrupt: async (c, s) => {
            if (call !== "interrupt") return base.interrupt(c, s);
            h.clock.advance(61_000);
            return "failed";
          },
          switchModel: async (c, s, m) => {
            if (call !== "switch") return base.switchModel(c, s, m);
            h.clock.advance(61_000);
            return "failed";
          },
        },
      }));
      expect(h.result()).toMatchObject({
        outcome: "failed",
        diagnostic: "timeout",
      });
      expect(h.agent.resumes()).toBe(0);
    },
  );
});

describe("what ran (US4, CI-004)", () => {
  test("a run that never created its session says nothing ran", async () => {
    const h = harness({ request: request(), imagePresent: false });
    await h.run();
    expect(h.result().diagnostic).toBe("image-missing");
    expect(h.result().ran).toBeNull();
  });

  test("a run on its primary names it, with no fallback", async () => {
    const h = harness({ request: request() });
    writesOutput(h);
    await h.run();
    expect(h.result().ran).toEqual({
      model: primary,
      thinking: "high",
      fallback: null,
    });
  });

  test("the context limit is set on the primary and the fallback", async () => {
    const h = harness({ request: request() });
    await h.run();
    const config = JSON.parse(
      h.containers.started().at(-1)?.env.OPENCODE_CONFIG_CONTENT ?? "{}",
    );
    expect(Object.keys(config.provider).toSorted()).toEqual([
      "opencode-go",
      "openrouter",
    ]);
  });
});
