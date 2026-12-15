// performReaction on the fake (CI-002, SC-004): the reaction waits for every
// save, and a refused save stops it.
import { expect, test } from "bun:test";
import { performReaction } from "../../src/adapters/page/reaction.ts";
import {
  type ApiRefusal,
  apiRefusal,
  isApiRefusal,
} from "../../src/domain/api.ts";
import type { StudioApi } from "../../src/ports.ts";
import { createFakeStudioApi } from "../../src/testing/studio-api.fake.ts";
import { password } from "../../src/testing/workspace.ts";

async function started() {
  const api = createFakeStudioApi();
  const session = await api.signIn("ana", password);
  if (isApiRefusal(session)) throw new Error("sign-in");
  const run = await api.startFlowRun(session.token, "form", null);
  if (isApiRefusal(run)) throw new Error("start");
  return { api, token: session.token, flowRun: run.flowRun };
}

/** The fake with its saves held until released, and every call recorded. */
function held(api: StudioApi) {
  const calls: string[] = [];
  const releases: (() => void)[] = [];
  const wrapped: StudioApi = {
    ...api,
    saveInput: async (...args) => {
      calls.push(`save ${args[3]}`);
      await new Promise<void>((release) => releases.push(release));
      return api.saveInput(...args);
    },
    react: async (...args) => {
      calls.push(`react ${args[4]}`);
      return api.react(...args);
    },
  };
  return { api: wrapped, calls, releases };
}

const tick = () => new Promise((done) => setTimeout(done, 5));

test("a reaction carries the selection revision shown to the person", async () => {
  const s = await started();
  let revision: number | undefined;
  const api: StudioApi = {
    ...s.api,
    react: async (...args) => {
      revision = args[5];
      return { state: "open" };
    },
  };
  await performReaction(
    api,
    s.token,
    s.flowRun,
    "ask",
    {
      saves: [],
      react: "approve",
      version: 1,
    },
    4,
  );
  expect(revision).toBe(4);
});

test("no reaction is sent while a save waits for Studio; it follows once the save is accepted", async () => {
  const s = await started();
  const h = held(s.api);
  const done = performReaction(h.api, s.token, s.flowRun, "ask", {
    saves: [
      { field: "topic", value: "Checkout" },
      { field: "count", value: 3 },
    ],
    react: "request-revision",
    version: 1,
  });
  await tick();
  expect(h.calls).toEqual(["save topic"]);
  h.releases[0]?.();
  await tick();
  expect(h.calls).toEqual(["save topic", "save count"]);
  h.releases[1]?.();
  expect(await done).toEqual({ state: "writing" });
  expect(h.calls).toEqual([
    "save topic",
    "save count",
    "react request-revision",
  ]);
  const step = await s.api.step(s.token, s.flowRun, "ask");
  expect(isApiRefusal(step) ? step.code : step.step.state).toBe("writing");
});

test("a refused save stops the reaction and answers the refusal", async () => {
  const s = await started();
  const calls: string[] = [];
  const refusing: StudioApi = {
    ...s.api,
    saveInput: async (...args) => {
      calls.push(`save ${args[3]}`);
      return apiRefusal(409, "stale-version", "stale");
    },
    react: async (...args) => {
      calls.push("react");
      return s.api.react(...args);
    },
  };
  const answer = (await performReaction(refusing, s.token, s.flowRun, "ask", {
    saves: [{ field: "topic", value: "Checkout" }],
    react: "request-revision",
    version: 1,
  })) as ApiRefusal;
  expect(answer.code).toBe("stale-version");
  expect(calls).toEqual(["save topic"]);
});

test("a refused reaction is answered as it came", async () => {
  const s = await started();
  const answer = await performReaction(s.api, s.token, s.flowRun, "ask", {
    saves: [],
    react: "request-revision",
    version: 1,
  });
  expect(isApiRefusal(answer) && answer.code).toBe("required-input");
});
