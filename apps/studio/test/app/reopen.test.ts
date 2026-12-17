// Reopening a finished step (specs/110-reopen-step): through the API, a
// person reopens a finished step of the newest flow run with a reason; a new
// flow run starts from that step, the steps before it carry over, the
// reopened run is superseded, and every step from the reopened one on loses
// its approval and needs its rule again.
import { describe, expect, test } from "bun:test";
import { ideaYaml } from "../../src/testing/fixtures.ts";
import { ideaAtShape, type Studio, shapedFields, studio } from "./harness.ts";

const reopenable = {
  ...structuredClone(ideaYaml),
  reopen: { roles: ["engineering"] },
};

/** Studio with the idea flow reopenable by engineering, and the Orchestrator's reader at the end of the facts. */
async function setup() {
  const s = studio();
  s.workspace.files.flows = [
    { file: "idea.yaml", content: { parsed: structuredClone(reopenable) } },
  ];
  for (const person of ["ana", "bea", "caio", "dan"]) await s.signIn(person);
  return s;
}

const orchestratorReads = (s: Studio) =>
  s.ports.store.transaction(async (tx) => {
    tx.state.readerPositions.set("orchestrator", tx.state.facts.length);
    return { commit: true, result: null };
  });

/** Adds Orchestrator facts of the artifact, as the fact log would hold them. */
const orchestratorFacts = (
  s: Studio,
  artifact: string,
  flowRun: string,
  facts: readonly Readonly<{
    type: string;
    payload: Record<string, unknown>;
  }>[],
) =>
  s.ports.store.transaction(async (tx) => {
    for (const fact of facts)
      tx.state.facts.push({
        id: crypto.randomUUID(),
        version: 1,
        time: "2026-12-16T10:00:00Z",
        producer: "orchestrator",
        actor: { kind: "component", id: "orchestrator" },
        artifact,
        flowRun,
        ...fact,
      });
    tx.state.readerPositions.set("orchestrator", tx.state.facts.length);
    return { commit: true, result: null };
  });

const lastWork = (s: Studio) => {
  const item = s.work().at(-1);
  if (item === undefined) throw new Error("no work enqueued");
  return item.event as {
    id: string;
    flowRun: string;
    payload: { input: Record<string, unknown> };
  };
};

/** The idea flow, finished: describe approved on version 2, shape on version 1. */
async function finishedIdea(s: Studio) {
  const { flowRun, artifact } = await ideaAtShape(s);
  const start = lastWork(s);
  await s.endItem(start.id, {
    kind: "completed",
    files: { "fields.json": shapedFields() },
  });
  s.markWork();
  const approved = await s.call(
    "POST",
    `/flow-runs/${flowRun}/steps/shape/reactions`,
    "ana",
    { version: 1, reaction: "approve" },
  );
  expect(approved.body).toEqual({ state: "finished" });
  await orchestratorReads(s);
  return { flowRun, artifact };
}

const facts = (s: Studio) => s.committed().facts;

describe("reopening the last step", () => {
  test("starts a new run from the step, carries the earlier step and supersedes the run", async () => {
    const s = await setup();
    const { flowRun, artifact } = await finishedIdea(s);
    const before = facts(s).length;
    const reopened = await s.call(
      "POST",
      `/flow-runs/${flowRun}/steps/shape/reopen`,
      "bea",
      { reason: "  The audience is wrong  " },
    );
    expect(reopened.status).toBe(201);
    const newRun = reopened.body.flowRun as string;
    expect(reopened.body).toEqual({ artifact, flowRun: newRun });

    const read = await s.call("GET", `/artifacts/${artifact}`, "bea");
    const runs = read.body.flowRuns as Record<string, unknown>[];
    expect(runs.map((r) => [r.ordinal, r.state, r.supersededBy])).toEqual([
      [1, "superseded", newRun],
      [2, "running", null],
    ]);
    expect(runs[1]?.reopened).toMatchObject({
      flowRun,
      step: "shape",
      reason: "The audience is wrong",
      by: "bea",
    });
    expect(runs[1]?.startedBy).toBe("bea");
    expect(
      ((runs[1]?.steps ?? []) as Record<string, unknown>[]).map((step) => [
        step.id,
        step.state,
        step.version,
      ]),
    ).toEqual([
      ["describe", "finished", 2],
      ["shape", "writing", 1],
    ]);

    const written = facts(s).slice(before);
    expect(written.map((f) => [f.type, f.flowRun])).toEqual([
      ["step.reopened", flowRun],
      ["version.approval-lost", flowRun],
      ["flow-run.started", newRun],
    ]);
    expect(written[0]).toMatchObject({
      actor: { kind: "person", id: "bea" },
      artifactVersion: `${flowRun}/shape/1`,
      payload: {
        step: "shape",
        number: 1,
        reason: "The audience is wrong",
        roles: ["engineering"],
        newFlowRun: newRun,
      },
    });
    expect(written[1]).toMatchObject({
      actor: { kind: "component", id: "studio" },
      payload: {
        step: "shape",
        number: 1,
        reopenedStep: "shape",
        approvals: [{ person: "ana", roles: ["product"] }],
      },
    });

    const round = lastWork(s);
    expect(round.flowRun).toBe(newRun);
    const input = round.payload.input;
    expect(input.kind).toBe("revision");
    expect(input.step).toMatchObject({ id: "shape", version: 2 });
    expect(input.reopened).toEqual({
      flowRun,
      step: "shape",
      reason: "The audience is wrong",
      by: "bea",
    });
    expect(
      (input.history as { number: number; reactions: unknown[] }[]).map((v) => [
        v.number,
        v.reactions,
      ]),
    ).toEqual([
      [
        1,
        [
          {
            person: "ana",
            reaction: "approve",
            roles: ["product"],
            counts: true,
            snapshot: {},
          },
        ],
      ],
    ]);
    expect(
      (input.finishedSteps as { flowRun: string; step: string }[]).map((f) => [
        f.flowRun,
        f.step,
      ]),
    ).toEqual([[newRun, "describe"]]);
  });

  test("people approve again under the same rule, and the run finishes with the title", async () => {
    const s = await setup();
    const { flowRun } = await finishedIdea(s);
    const newRun = (
      await s.call("POST", `/flow-runs/${flowRun}/steps/shape/reopen`, "bea", {
        reason: "Wrong audience",
      })
    ).body.flowRun as string;
    await s.endItem(lastWork(s).id, {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    });
    const step = await s.call("GET", `/flow-runs/${newRun}/steps/shape`, "ana");
    expect((step.body.current as { number: number }).number).toBe(2);
    expect(step.body.rule).toMatchObject({
      minPeople: 1,
      roles: [],
      met: false,
    });
    expect(
      (step.body.history as { number: number }[]).map((v) => v.number),
    ).toEqual([1]);
    const approved = await s.call(
      "POST",
      `/flow-runs/${newRun}/steps/shape/reactions`,
      "ana",
      { version: 2, reaction: "approve" },
    );
    expect(approved.body).toEqual({ state: "finished" });
    const approval = facts(s).findLast((f) => f.type === "version.approved");
    expect(approval).toMatchObject({
      flowRun: newRun,
      artifactVersion: `${newRun}/shape/2`,
      actor: { id: "ana" },
    });
    expect(facts(s).at(-1)).toMatchObject({
      type: "flow-run.finished",
      flowRun: newRun,
      payload: { flow: "idea", title: null },
    });
  });

  test("the superseded run takes no write, and a late round result for it records nothing", async () => {
    const s = await setup();
    const { flowRun } = await ideaAtShape(s);
    const shapeRound = lastWork(s);
    // describe finished; shape is writing. Reopen describe of the running run.
    await orchestratorReads(s);
    const newRun = (
      await s.call(
        "POST",
        `/flow-runs/${flowRun}/steps/describe/reopen`,
        "bea",
        {
          reason: "Missing context",
        },
      )
    ).body.flowRun as string;
    expect(newRun).toBeString();
    const before = facts(s).length;
    await s.endItem(shapeRound.id, {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    });
    expect(facts(s).length).toBe(before);
    const old = await s.call("GET", `/flow-runs/${flowRun}/steps/shape`, "ana");
    expect(old.body.flowRunState).toBe("superseded");
    expect(old.body.actions).toEqual([]);
    const refused = await s.call(
      "POST",
      `/flow-runs/${flowRun}/steps/describe/retry`,
      "ana",
    );
    expect(refused.status).toBe(409);
    expect(refused.body.error?.code).toBe("flow-run-superseded");
  });
});

describe("reopening a middle step", () => {
  test("every later step loses its approval and revises its version from the new upstream", async () => {
    const s = await setup();
    const { flowRun } = await finishedIdea(s);
    const before = facts(s).length;
    const newRun = (
      await s.call(
        "POST",
        `/flow-runs/${flowRun}/steps/describe/reopen`,
        "caio",
        {
          reason: "The idea is two ideas",
        },
      )
    ).body.flowRun as string;
    expect(
      facts(s)
        .slice(before)
        .filter((f) => f.type === "version.approval-lost")
        .map((f) => (f.payload as { step: string; number: number }).step),
    ).toEqual(["describe", "shape"]);
    const describeRound = lastWork(s);
    expect(describeRound.payload.input).toMatchObject({
      kind: "revision",
      step: { id: "describe", version: 3 },
      reopened: { step: "describe", by: "caio" },
    });
    const waiting = await s.call(
      "GET",
      `/flow-runs/${newRun}/steps/shape`,
      "ana",
    );
    expect(waiting.body.step).toMatchObject({ state: "waiting" });
    expect(waiting.body.current).toBeNull();
    expect(
      (waiting.body.history as { number: number }[]).map((v) => v.number),
    ).toEqual([1]);
    s.markWork();
    await s.endItem(describeRound.id, {
      kind: "completed",
      files: {
        "fields.json": JSON.stringify({
          fields: [
            {
              name: "idea",
              component: "textarea",
              props: { label: "What is the idea?" },
              readOnly: true,
              required: true,
              value: "Faster checkout, one idea",
            },
          ],
        }),
      },
    });
    expect(
      (
        await s.call(
          "POST",
          `/flow-runs/${newRun}/steps/describe/reactions`,
          "ana",
          { version: 3, reaction: "approve" },
        )
      ).body,
    ).toEqual({ state: "finished" });
    const shapeRound = lastWork(s);
    const input = shapeRound.payload.input as {
      kind: string;
      step: { version: number };
      finishedSteps: { step: string; number: number; flowRun: string }[];
      history: { number: number }[];
    };
    expect(input.kind).toBe("revision");
    expect(input.step.version).toBe(2);
    expect(input.history.map((v) => v.number)).toEqual([1]);
    expect(
      input.finishedSteps.map((f) => [f.flowRun, f.step, f.number]),
    ).toEqual([[newRun, "describe", 3]]);
  });
});

describe("refusals", () => {
  test("roles, the newest run, an unfinished step, and the artifact read say why", async () => {
    const s = await setup();
    const { flowRun, artifact } = await finishedIdea(s);
    const reopen = (person: string, run = flowRun, step = "shape") =>
      s.call("POST", `/flow-runs/${run}/steps/${step}/reopen`, person, {
        reason: "Wrong",
      });
    for (const person of ["ana", "dan"]) {
      const refused = await reopen(person);
      expect(refused.status).toBe(403);
      expect(refused.body.error?.code).toBe("role-required");
    }
    const asAna = await s.call("GET", `/artifacts/${artifact}`, "ana");
    const steps = (
      asAna.body.flowRuns as { steps: Record<string, unknown>[] }[]
    )[0]?.steps;
    expect(steps?.[1]?.reopen).toEqual({
      canReopen: false,
      reason: {
        code: "role-required",
        message:
          "ana holds none of the roles the flow idea names under reopen: engineering",
      },
    });
    const asBea = await s.call(
      "GET",
      `/flow-runs/${flowRun}/steps/shape`,
      "bea",
    );
    expect(asBea.body.reopen).toEqual({ canReopen: true });
    expect(asBea.body.actions).toEqual(["reopen"]);

    const newRun = (await reopen("bea")).body.flowRun as string;
    const notNewest = await reopen("bea", flowRun, "describe");
    expect(notNewest.body.error?.code).toBe("flow-run-not-newest");
    const writing = await reopen("bea", newRun, "shape");
    expect(writing.body.error?.code).toBe("step-not-finished");
    const missing = await s.call(
      "POST",
      `/flow-runs/${newRun}/steps/nothing/reopen`,
      "bea",
      { reason: "x" },
    );
    expect(missing.status).toBe(404);
  });

  test("a flow without reopen roles lets nobody reopen", async () => {
    const s = studio();
    await s.signIn("ana");
    const { flowRun } = await finishedIdea(s);
    const refused = await s.call(
      "POST",
      `/flow-runs/${flowRun}/steps/shape/reopen`,
      "ana",
      { reason: "Wrong" },
    );
    expect(refused.body.error).toEqual({
      code: "role-required",
      message:
        "the flow idea names no roles under reopen, so nobody may reopen its steps",
    });
  });

  test("a merged pull request freezes the artifact", async () => {
    const s = await setup();
    const { flowRun, artifact } = await finishedIdea(s);
    await orchestratorFacts(s, artifact, flowRun, [
      {
        type: "execution-run.started",
        payload: { executionRun: "e1" },
      },
      {
        type: "pull-request.merged",
        payload: { executionRun: "e1", number: 7 },
      },
      { type: "execution-run.finished", payload: { executionRun: "e1" } },
    ]);
    const refused = await s.call(
      "POST",
      `/flow-runs/${flowRun}/steps/shape/reopen`,
      "bea",
      { reason: "Too late" },
    );
    expect(refused.status).toBe(409);
    expect(refused.body.error?.code).toBe("artifact-frozen");
    const read = await s.call(
      "GET",
      `/flow-runs/${flowRun}/steps/describe`,
      "bea",
    );
    expect(read.body.reopen).toMatchObject({
      canReopen: false,
      reason: { code: "artifact-frozen" },
    });
  });

  test("a pull request merged outside Quatilo freezes the artifact; one closed outside does not (specs/112-merged-outside)", async () => {
    const s = await setup();
    const { flowRun, artifact } = await finishedIdea(s);
    const reopen = () =>
      s.call("GET", `/flow-runs/${flowRun}/steps/describe`, "bea");
    await orchestratorFacts(s, artifact, flowRun, [
      { type: "execution-run.started", payload: { executionRun: "e1" } },
      { type: "execution-run.finished", payload: { executionRun: "e1" } },
      {
        type: "pull-request.closed-outside",
        payload: { executionRun: "e1", number: 7, by: "tomas", at: null },
      },
    ]);
    expect((await reopen()).body.reopen).toEqual({ canReopen: true });
    await orchestratorFacts(s, artifact, flowRun, [
      {
        type: "pull-request.merged",
        payload: {
          executionRun: "e1",
          number: 8,
          outside: { by: "rosa", at: "2026-12-17T10:00:00Z" },
        },
      },
    ]);
    expect((await reopen()).body.reopen).toMatchObject({
      canReopen: false,
      reason: { code: "artifact-frozen" },
    });
  });

  test("a running or stopped execution, or an unread flow end, refuses until it ends", async () => {
    const s = await setup();
    const { flowRun, artifact } = await finishedIdea(s);
    const reopen = () =>
      s.call("POST", `/flow-runs/${flowRun}/steps/shape/reopen`, "bea", {
        reason: "Wrong",
      });
    await orchestratorFacts(s, artifact, flowRun, [
      { type: "execution-run.started", payload: { executionRun: "e1" } },
    ]);
    const running = await reopen();
    expect(running.body.error).toEqual({
      code: "execution-run-going",
      message:
        "the execution run e1 is running on the artifact; reopen a step when it ends",
    });
    await orchestratorFacts(s, artifact, flowRun, [
      { type: "execution-run.stopped", payload: { executionRun: "e1" } },
    ]);
    expect((await reopen()).body.error?.message).toContain(
      "stopped for a person",
    );
    await orchestratorFacts(s, artifact, flowRun, [
      { type: "execution-run.resolved", payload: { executionRun: "e1" } },
    ]);
    await s.ports.store.transaction(async (tx) => {
      tx.state.readerPositions.set("orchestrator", 0);
      return { commit: true, result: null };
    });
    expect((await reopen()).body.error?.message).toContain("has not yet read");
    await orchestratorReads(s);
    expect((await reopen()).status).toBe(201);
  });
});
