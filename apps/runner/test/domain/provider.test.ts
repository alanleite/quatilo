// Which OpenCode errors are the provider's, and when a waiting retry counts
// (specs/018-workspace-models, research R1 to R3, FR-010, CI-001).
import { describe, expect, test } from "bun:test";
import {
  fallbackReason,
  longWaitMs,
  maskedMessage,
  type ProviderError,
  providerSignal,
  ranOf,
  usableFallback,
} from "../../src/domain/provider.ts";

const error = (
  type: string,
  extra: Partial<ProviderError> = {},
): ProviderError => ({
  type,
  status: null,
  message: "m",
  retryAfterMs: null,
  ...extra,
});

describe("fallbackReason", () => {
  test.each([
    ["provider.auth", "credential-refused"],
    ["provider.quota", "usage-limit"],
    ["provider.go-limit", "usage-limit"],
    ["provider.rate-limit", "rate-limit"],
    ["provider.internal", "provider-unavailable"],
    ["provider.transport", "provider-unavailable"],
  ])("%s is %s", (type, reason) => {
    expect(fallbackReason(error(type))).toBe(reason as never);
  });

  test.each([
    "provider.invalid-request",
    "provider.invalid-output",
    "provider.no-route",
    "provider.context-overflow",
    "aborted",
    "tool.failed",
    "",
    "constructor",
    "toString",
  ])("%s is not the provider's", (type) => {
    expect(fallbackReason(error(type))).toBeNull();
  });
});

describe("providerSignal", () => {
  test("no problem is no signal", () => {
    expect(providerSignal(null)).toBeNull();
  });

  test("a session that failed with a provider error counts at once", () => {
    for (const type of [
      "provider.auth",
      "provider.quota",
      "provider.rate-limit",
      "provider.internal",
      "provider.transport",
    ])
      expect(
        providerSignal({ error: error(type), waiting: false })?.error.type,
      ).toBe(type);
  });

  test("a session that failed with any other error is no signal", () => {
    expect(
      providerSignal({
        error: error("provider.invalid-output"),
        waiting: false,
      }),
    ).toBeNull();
  });

  test("a waiting retry counts only when the provider asked for 30 seconds or more", () => {
    for (const type of [
      "provider.rate-limit",
      "provider.internal",
      "provider.transport",
    ]) {
      expect(
        providerSignal({
          error: error(type, { retryAfterMs: longWaitMs }),
          waiting: true,
        })?.error.type,
      ).toBe(type);
      expect(
        providerSignal({
          error: error(type, { retryAfterMs: longWaitMs - 1 }),
          waiting: true,
        }),
      ).toBeNull();
      expect(providerSignal({ error: error(type), waiting: true })).toBeNull();
    }
  });

  test("a waiting retry of a bad answer never counts, however long", () => {
    expect(
      providerSignal({
        error: error("provider.invalid-output", { retryAfterMs: 900_000 }),
        waiting: true,
      }),
    ).toBeNull();
  });
});

describe("usableFallback", () => {
  const primary = { model: "opencode-go/glm-5.4", thinking: "high" };

  test("none without a fallback or when it is the primary", () => {
    expect(usableFallback(primary, undefined)).toBeNull();
    expect(usableFallback(primary, { ...primary })).toBeNull();
  });

  test("another model, or the same model with another thinking", () => {
    expect(usableFallback(primary, { model: "openrouter/x" })).toEqual({
      model: "openrouter/x",
    });
    expect(
      usableFallback(primary, { model: primary.model, thinking: "low" }),
    ).toEqual({ model: primary.model, thinking: "low" });
  });
});

describe("ranOf and maskedMessage", () => {
  test("ran names the model, its thinking or null, and the reason", () => {
    expect(ranOf({ model: "a/b" }, null)).toEqual({
      model: "a/b",
      thinking: null,
      fallback: null,
    });
    expect(ranOf({ model: "a/b", thinking: "low" }, "rate-limit")).toEqual({
      model: "a/b",
      thinking: "low",
      fallback: "rate-limit",
    });
  });

  test("a key-like run is replaced and the message cut to 300 characters", () => {
    expect(
      maskedMessage(
        "Incorrect API key provided: sk-or-v1-abcdefghijklmnopqrstuvwxyz0123",
      ),
    ).toBe("Incorrect API key provided: …");
    expect(maskedMessage("You have reached your 5-hour usage limit")).toBe(
      "You have reached your 5-hour usage limit",
    );
    expect(maskedMessage("word ".repeat(100))).toHaveLength(300);
    expect(maskedMessage("key: abcd.EFGH/ijkl+MNOP=qrst.uvwx")).toBe("key: …");
  });
});
