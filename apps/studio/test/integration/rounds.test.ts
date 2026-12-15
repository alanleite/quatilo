// Self-healing rounds through Studio's process and the real work queue, with
// the test playing the Runner and no model call (User Story 4, SC-004, T030),
// and the updates stream on the real server (User Story 8).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { postgresFactStore } from "@quatilo/fact-log";
import { ideaYaml } from "../../src/testing/fixtures.ts";
import { admin, pool, recreate, urlAs } from "./setup.ts";
import {
  fixtureWorkspace,
  removeFolder,
  runnerDouble,
  startStudio,
  waitFor,
} from "./studio-process.ts";

const runnerSql = pool(urlAs("components"));
const inspect = admin();
const runner = runnerDouble(runnerSql);

const valid = (extra: unknown[] = []) =>
  JSON.stringify({
    fields: [
      {
        name: "problem",
        component: "textarea",
        props: { label: "Problem" },
        readOnly: true,
        required: true,
        value: "Slow",
      },
      {
        name: "audience",
        component: "textarea",
        props: { label: "Audience" },
        readOnly: true,
        required: true,
        value: "Buyers",
      },
      ...extra,
    ],
  });
const missingAudience = JSON.stringify({
  fields: [
    {
      name: "problem",
      component: "textarea",
      props: { label: "Problem" },
      readOnly: true,
      required: true,
      value: "Slow",
    },
  ],
});

let studio: Awaited<ReturnType<typeof startStudio>>;
const workspace = fixtureWorkspace();
writeFileSync(
  join(workspace, "flows/idea.yaml"),
  JSON.stringify({
    ...ideaYaml,
    steps: ideaYaml.steps.map((step, index) =>
      index === 0
        ? {
            ...step,
            fields: step.fields.map((field) => ({
              ...field,
              readOnly: true,
              required: false,
            })),
          }
        : step,
    ),
  }),
);
afterAll(async () => {
  await studio?.stop();
  removeFolder(workspace);
});
let flowRun = "";
let artifact = "";
const shape = () => `/flow-runs/${flowRun}/steps/shape`;
const stateOf = async () => (await studio.call("GET", shape(), "ana")).body;
const items = () =>
  inspect<{ id: string; attempt_limit: number | null; state: string }[]>`
    select id::text, attempt_limit, state from quatilo.work_items order by seq`;
const factTypes = async () => {
  const store = postgresFactStore(inspect);
  const facts = await store.transaction(async (tx) => ({
    commit: false,
    result: await store.ofFlowRun(tx, flowRun),
  }));
  return facts.map((fact) => fact.type);
};

beforeAll(async () => {
  await recreate();
  studio = await startStudio(workspace);
  await studio.signIn("ana");
  const started = await studio.call("POST", "/flow-runs", "ana", {
    flow: "idea",
  });
  flowRun = started.body.flowRun as string;
  artifact = started.body.artifact as string;
  const describeStep = `/flow-runs/${flowRun}/steps/describe`;
  const approved = await studio.call(
    "POST",
    `${describeStep}/reactions`,
    "ana",
    { version: 1, reaction: "approve" },
  );
  expect(approved.body).toEqual({ state: "finished" });
}, 30_000);

describe("self-healing rounds on the real queue", () => {
  test("a failed attempt, then a valid result: one version, no round.failed", async () => {
    const first = await runner.claim();
    expect(first?.attempt).toBe(1);
    expect((await items())[0]?.attempt_limit).toBe(3);
    await runner.finish(first as NonNullable<typeof first>, {
      diagnostic: "timeout",
    });
    const second = await runner.claim();
    expect(second?.attempt).toBe(2);
    await runner.finish(second as NonNullable<typeof second>, {
      files: { "fields.json": valid() },
    });
    const open = await waitFor(
      stateOf,
      (b) => (b.step as { state: string }).state === "open",
    );
    expect((open.current as { number: number }).number).toBe(1);
    expect(await factTypes()).not.toContain("round.failed");
    expect(
      (await factTypes()).filter((t) => t === "version.recorded"),
    ).toHaveLength(2);
  }, 30_000);

  test("an invalid result, a lease that ran out and another invalid result: the round fails after three attempts", async () => {
    const [beforeRevision] = await inspect<{ revision: string }[]>`
      select revision from quatilo.artifact_collection_revision`;
    const revised = await studio.call("POST", `${shape()}/reactions`, "ana", {
      version: 1,
      reaction: "request-revision",
    });
    expect(revised.body).toEqual({ state: "writing" });
    const first = await runner.claim();
    await runner.finish(first as NonNullable<typeof first>, {
      files: { "fields.json": missingAudience },
    });
    const retried = await waitFor(items, (rows) => rows.length === 3);
    expect(retried.map((r) => r.attempt_limit)).toEqual([3, 3, 2]);
    const again = await runner.claim(50);
    expect(again?.payload.input).toMatchObject({
      problems: ["fields.json: the declared field audience is missing"],
    });
    await Bun.sleep(100);
    const afterLease = await runner.claim();
    expect(afterLease?.attempt).toBe(2);
    await runner.finish(afterLease as NonNullable<typeof afterLease>, {
      files: { "fields.json": missingAudience },
    });
    const failed = await waitFor(
      stateOf,
      (b) => (b.step as { state: string }).state === "failed",
    );
    expect(failed.round).toMatchObject({ state: "failed", attempts: 3 });
    const [afterRevision] = await inspect<{ revision: string }[]>`
      select revision from quatilo.artifact_collection_revision`;
    expect(Number(afterRevision?.revision)).toBeGreaterThan(
      Number(beforeRevision?.revision),
    );
    expect(failed.actions).toEqual(["retry"]);
    expect(await items()).toHaveLength(3);
    expect(await factTypes()).toContain("round.failed");
  }, 30_000);

  test("asking again starts three new attempts, and the updates stream signals the change", async () => {
    const [beforeRevision] = await inspect<{ revision: string }[]>`
      select revision from quatilo.artifact_collection_revision`;
    const controller = new AbortController();
    const response = await fetch(
      `${studio.base}/artifacts/${artifact}/updates`,
      {
        headers: { authorization: `Bearer ${await signInToken()}` },
        signal: controller.signal,
      },
    );
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    const received = (async () => {
      let text = "";
      while (!text.includes("event: changed")) {
        const chunk = await reader.read();
        if (chunk.done) break;
        text += new TextDecoder().decode(chunk.value);
      }
      return text;
    })();
    await Bun.sleep(300);
    const asked = Date.now();
    const retry = await studio.call("POST", `${shape()}/retry`, "ana");
    expect(retry.body).toEqual({ state: "writing" });
    const [afterRevision] = await inspect<{ revision: string }[]>`
      select revision from quatilo.artifact_collection_revision`;
    expect(Number(afterRevision?.revision)).toBeGreaterThan(
      Number(beforeRevision?.revision),
    );
    expect(await received).toContain("event: changed\ndata: \n\n");
    expect(Date.now() - asked).toBeLessThan(2500);
    controller.abort();
    const rows = await items();
    expect(rows.at(-1)?.attempt_limit).toBe(3);
  }, 30_000);

  test("a work item given up fails its round", async () => {
    for (let n = 1; n <= 3; n++) {
      const claimed = await runner.claim();
      expect(claimed?.attempt).toBe(n);
      await runner.finish(claimed as NonNullable<typeof claimed>, {
        diagnostic: "session-error",
      });
    }
    expect((await items()).at(-1)?.state).toBe("given-up");
    const failed = await waitFor(
      stateOf,
      (b) => (b.step as { state: string }).state === "failed",
    );
    expect(failed.round).toMatchObject({ attempts: 3 });
    expect((failed.round as { problems: string[] }).problems).toHaveLength(3);
    expect(studio.answers.join("\n")).not.toContain("sha256:");
  }, 30_000);
});

async function signInToken(): Promise<string> {
  const answer = await studio.call("POST", "/sessions", null, {
    username: "ana",
    password: "a-long-password",
  });
  return answer.body.token as string;
}
