// A save started on leaving a field and a reaction that follows run in order
// (code review round 2): the value the person approves is the last one they
// typed, even when the earlier save is slow.
import { expect, test } from "bun:test";
import { performReaction } from "../../src/adapters/page/reaction.ts";
import { createSerial } from "../../src/adapters/page/serial.ts";
import { isApiRefusal } from "../../src/domain/api.ts";
import type { StudioApi } from "../../src/ports.ts";
import { createFakeStudioApi } from "../../src/testing/studio-api.fake.ts";
import { password } from "../../src/testing/workspace.ts";

const tick = () => new Promise((done) => setTimeout(done, 5));

test("a slow save of an earlier value lands before the reaction's save of the later one", async () => {
  const fake = createFakeStudioApi();
  const session = await fake.signIn("ana", password);
  if (isApiRefusal(session)) throw new Error("sign-in");
  const run = await fake.startFlowRun(session.token, "form", null);
  if (isApiRefusal(run)) throw new Error("start");
  const calls: string[] = [];
  let release = () => {};
  const api: StudioApi = {
    ...fake,
    saveInput: async (...args) => {
      calls.push(`save ${String(args[5])}`);
      if (args[5] === "A")
        await new Promise<void>((done) => {
          release = done;
        });
      return fake.saveInput(...args);
    },
    react: async (...args) => {
      calls.push("react");
      return fake.react(...args);
    },
  };
  const serial = createSerial();
  const left = serial(() =>
    api.saveInput(session.token, run.flowRun, "ask", "topic", 1, "A"),
  );
  const reacted = serial(() =>
    performReaction(api, session.token, run.flowRun, "ask", {
      saves: [{ field: "topic", value: "B" }],
      react: "request-revision",
      version: 1,
    }),
  );
  await tick();
  expect(calls).toEqual(["save A"]);
  release();
  await left;
  expect(await reacted).toEqual({ state: "writing" });
  expect(calls).toEqual(["save A", "save B", "react"]);
  const step = await fake.step(session.token, run.flowRun, "ask");
  if (isApiRefusal(step)) throw new Error("step");
  expect(step.current?.reactions[0]?.snapshot).toEqual({ topic: "B" });
});

test("a failed task does not stop the next one", async () => {
  const serial = createSerial();
  const failed = serial(async () => {
    throw new Error("lost");
  });
  await expect(failed).rejects.toThrow("lost");
  expect(await serial(async () => "next")).toBe("next");
});
