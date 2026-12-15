import { describe, expect, test } from "bun:test";
import { opencodeConfig } from "../../src/domain/container-spec.ts";
import {
  containerName,
  messageIdFrom,
  runName,
  serverPasswordFrom,
  sessionIdFrom,
} from "../../src/domain/names.ts";

const a = "0F1E2D3C-4B5A-4978-8695-A4B3C2D1E0F9";
const b = "11111111-2222-4333-8444-555555555555";

describe("names", () => {
  test("a run's folder and container are named after its id and attempt", () => {
    const run = { runId: "run-7f3a", attempt: 2 };
    expect(runName(run)).toBe("run-7f3a-2");
    expect(containerName(run)).toBe("quatilo-run-run-7f3a-2");
  });

  test("session and message ids are OpenCode's prefixes and a UUID's hex", () => {
    expect(sessionIdFrom(a)).toBe("ses_0f1e2d3c4b5a49788695a4b3c2d1e0f9");
    expect(messageIdFrom(a)).toBe("msg_0f1e2d3c4b5a49788695a4b3c2d1e0f9");
  });

  test("the server password is 64 hexadecimal characters from two UUIDs", () => {
    const password = serverPasswordFrom(a, b);
    expect(password).toMatch(/^[0-9a-f]{64}$/);
    expect(password).not.toBe(serverPasswordFrom(b, a));
  });
});

describe("opencodeConfig", () => {
  test("sets the context limit on the request's model, under its provider", () => {
    expect(
      opencodeConfig(["openrouter/anthropic/claude-haiku-5.5"], 1234),
    ).toEqual({
      provider: {
        openrouter: {
          models: {
            "anthropic/claude-haiku-5.5": { limit: { context: 1234 } },
          },
        },
      },
    });
    expect(opencodeConfig(["opencode-go/glm-5.3-flash"], 99)).toEqual({
      provider: {
        "opencode-go": {
          models: { "glm-5.3-flash": { limit: { context: 99 } } },
        },
      },
    });
  });

  test("sets it on the fallback too, two models of one provider under it (spec 018)", () => {
    expect(
      opencodeConfig(
        ["opencode-go/glm-5.4", "openrouter/a/b", "opencode-go/kimi-k3.1-pro"],
        500,
      ),
    ).toEqual({
      provider: {
        "opencode-go": {
          models: {
            "glm-5.4": { limit: { context: 500 } },
            "kimi-k3.1-pro": { limit: { context: 500 } },
          },
        },
        openrouter: { models: { "a/b": { limit: { context: 500 } } } },
      },
    });
  });
});
