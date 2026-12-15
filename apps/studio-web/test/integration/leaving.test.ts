import { expect, test } from "bun:test";
import {
  createHttpStudioApi,
  keepaliveBytes,
} from "../../src/adapters/http-studio-api.ts";
import { knownComponents } from "../../src/adapters/page/fields.tsx";
import {
  type InputSave,
  saveLeftInputs,
} from "../../src/adapters/page/leaving.ts";
import { createSerial } from "../../src/adapters/page/serial.ts";
import { isApiRefusal } from "../../src/domain/api.ts";
import { type Drafts, parseInput } from "../../src/domain/fields.ts";
import { stepPage } from "../../src/domain/step-page.ts";
import { createFakeStudioApi } from "../../src/testing/studio-api.fake.ts";
import { password } from "../../src/testing/workspace.ts";

async function started() {
  const api = createFakeStudioApi();
  const session = await api.signIn("ana", password);
  if (isApiRefusal(session)) throw new Error("sign-in");
  const run = await api.startFlowRun(session.token, "form", null);
  if (isApiRefusal(run)) throw new Error("start");
  const step = async () => {
    const answer = await api.step(session.token, run.flowRun, "ask");
    if (isApiRefusal(answer)) throw new Error(answer.message);
    return answer;
  };
  const sent: string[] = [];
  const save: InputSave = (field, version, value) => {
    sent.push(`${field}=${JSON.stringify(value)}`);
    return api.saveInput(
      session.token,
      run.flowRun,
      "ask",
      field,
      version,
      value,
    );
  };
  return {
    save,
    sent,
    page: async (drafts: Drafts) =>
      stepPage(await step(), null, "ana", knownComponents, drafts),
    input: async () =>
      (await step()).current?.fields.find((f) => f.name === "topic")?.input ??
      null,
  };
}

test("saveLeftInputs saves each valid input typed and never left, and nothing without a version", async () => {
  const s = await started();
  const drafts = {
    topic: parseInput("textarea", "Checkout drops on the last step", 1),
    count: parseInput("number", "many", 1),
  };
  expect(await saveLeftInputs(await s.page(drafts), drafts, s.save)).toEqual([
    null,
  ]);
  expect(s.sent).toEqual(['topic="Checkout drops on the last step"']);
  expect(await s.input()).toBe("Checkout drops on the last step");
  expect(await saveLeftInputs(await s.page(drafts), drafts, s.save)).toEqual(
    [],
  );
  expect(await saveLeftInputs(null, drafts, s.save)).toEqual([]);
});

test("an input queued behind a pending write when the screen goes is sent at once when the page goes too", async () => {
  const s = await started();
  const serial = createSerial();
  let release!: () => void;
  void serial(() => new Promise<void>((done) => (release = done)));
  const drafts = { topic: parseInput("textarea", "Typed then left", 1) };
  const shown = await s.page(drafts);
  const screenGone = saveLeftInputs(shown, drafts, (field, at, value) =>
    serial(() => s.save(field, at, value)),
  );
  expect(s.sent).toEqual([]);
  expect(await saveLeftInputs(shown, drafts, s.save)).toEqual([null]);
  expect(await s.input()).toBe("Typed then left");
  release();
  expect(await screenGone).toEqual([null]);
  expect(s.sent).toEqual([
    'topic="Typed then left"',
    'topic="Typed then left"',
  ]);
});

test("an input save asks the browser to finish it after the page is gone, within one shared budget", async () => {
  const inits: RequestInit[] = [];
  const held: (() => void)[] = [];
  const api = createHttpStudioApi("/api", async (_url, init) => {
    inits.push(init ?? {});
    if (init?.method === "PUT" && String(init.body).includes("held"))
      await new Promise<void>((done) => held.push(done));
    return new Response(null, { status: 204 });
  });
  const save = (value: string) =>
    api.saveInput("t", "run", "ask", "topic", 1, value);
  expect(await save("Short")).toBeNull();
  expect(await save("x".repeat(keepaliveBytes))).toBeNull();
  expect(await save("ç".repeat(keepaliveBytes / 2))).toBeNull();
  await api.comment("t", "run", "ask", 1, "topic", "A note");
  const half = "held".repeat(keepaliveBytes / 8);
  const first = save(half);
  const second = save(half);
  for (const done of held) done();
  await Promise.all([first, second]);
  expect(await save("After")).toBeNull();
  expect(inits.map((init) => init.keepalive ?? false)).toEqual([
    true,
    false,
    false,
    false,
    true,
    false,
    true,
  ]);
  expect(JSON.parse(String(inits[0]?.body))).toEqual({
    version: 1,
    value: "Short",
  });
});
