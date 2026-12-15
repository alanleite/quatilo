// The fake OpenCode server passes the same contract suite as OpenCode.

import { expect, test } from "bun:test";
import { agentSessionSuite } from "../src/testing/agent-session.contract.ts";
import { createFakeAgentSession } from "../src/testing/agent-session.fake.ts";

let counter = 0;

const subagents = {
  skill: "orchestrate",
  children: [
    { agent: "child-a", model: "opencode-go/glm-5.3-flash" },
    { agent: "child-b", model: "openrouter/openai/gpt-4.1-nano" },
  ],
};

agentSessionSuite(
  "fake",
  async () => ({
    session: createFakeAgentSession(
      "fake-password-0000",
      {
        [subagents.skill]: { children: subagents.children },
        ask: { asks: "permission" },
        question: { asks: "question" },
      },
      {
        "refused/openai/gpt-4.1-nano": {
          error: {
            type: "provider.auth",
            status: 401,
            message: "User not found.",
            retryAfterMs: null,
          },
          mode: "fail",
        },
        "openrouter/quatilo/missing-model": {
          error: {
            type: "provider.invalid-request",
            status: 400,
            message: "not a valid model ID",
            retryAfterMs: null,
          },
          mode: "fail",
        },
      },
    ).session,
    connection: {
      endpoint: "http://127.0.0.1:1",
      password: "fake-password-0000",
    },
    model: "openrouter/anthropic/claude-haiku-5.5",
    subagents,
    permissionSkill: "ask",
    questionSkill: "question",
    plainSkill: "write-output",
    refusedModel: "refused/openai/gpt-4.1-nano",
    rejectedModel: "openrouter/quatilo/missing-model",
    ids: () => {
      counter += 1;
      return {
        sessionId: `ses_fake${counter}`,
        messageId: `msg_fake${counter}`,
      };
    },
    close: async () => {},
  }),
  5_000,
);

test("fake external integration reports connection and model discovery", async () => {
  const fake = createFakeAgentSession();
  fake.external(["pending", "connected"], ["pending", "ready"]);
  const connection = {
    endpoint: "http://127.0.0.1:1",
    password: "fake-password-0000",
  };
  const signal = new AbortController().signal;
  expect(
    await fake.session.connectExternal(
      connection,
      "claude-agent",
      1000,
      signal,
    ),
  ).toBe("pending");
  expect(
    await fake.session.connectExternal(
      connection,
      "claude-agent",
      1000,
      signal,
    ),
  ).toBe("connected");
  expect(
    await fake.session.externalModel(
      connection,
      "claude-agent/sonnet",
      1000,
      signal,
    ),
  ).toBe("pending");
  expect(
    await fake.session.externalModel(
      connection,
      "claude-agent/sonnet",
      1000,
      signal,
    ),
  ).toBe("ready");
});
