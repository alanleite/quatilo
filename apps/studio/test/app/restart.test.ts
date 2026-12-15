// Running an execution again (specs/036-rerun-execution): the artifact
// tells the caller, per execution run, whether they may run it again now,
// and `POST /artifacts/{id}/execution-runs/{run}/restart` records the
// request as the person's fact, or refuses it.
import { describe, expect, test } from "bun:test";
import { projectFact } from "../../src/app/project-fact.ts";
import { type Studio, studio } from "./harness.ts";

const runA = "00000000-0000-4000-8000-0000000000a1";
const runB = "00000000-0000-4000-8000-0000000000b1";
const absent = "00000000-0000-4000-8000-0000000000f9";

const implementFile = (roles: readonly string[] = ["engineering"]) => ({
  file: "implement.yaml",
  content: {
    parsed: {
      version: 1,
      id: "implement",
      name: "Implement",
      restart: { roles: [...roles] },
      steps: [],
    },
  },
});

let order = 100;

/** Projects the Orchestrator's facts of one execution run on the artifact. */
async function runFacts(
  s: Studio,
  artifact: string,
  flowRun: string,
  run: string,
  ending: "finished" | "cancelled" | "stopped" | null,
) {
  const fact = (type: string, payload: Record<string, unknown>) => ({
    order: ++order,
    type,
    time: "2026-12-10T10:00:00Z",
    artifact,
    flowRun,
    actor: { kind: "component", id: "orchestrator" },
    payload: { executionRun: run, ...payload },
  });
  const facts = [
    fact("execution-run.started", {
      execution: { id: "implement", name: "Implement", version: 1 },
      branch: "quatilo/x",
      cause: { kind: "listener", listener: "plan" },
    }),
    ...(ending === null
      ? []
      : [
          fact(`execution-run.${ending}`, {
            kind: ending === "finished" ? undefined : "failed",
            merged: [],
            need: null,
          }),
        ]),
  ];
  await s.ports.store.transaction(async (tx) => {
    for (const f of facts)
      await projectFact(s.ports.artifactEvents, f, tx, s.ports.store);
    return { commit: true, result: null };
  });
}

async function setup(
  ending: "finished" | "cancelled" | "stopped" | null = "cancelled",
) {
  const s = studio();
  s.workspace.files.executions = [implementFile()];
  await s.signIn("ana");
  await s.signIn("caio");
  const started = await s.call("POST", "/flow-runs", "caio", { flow: "idea" });
  const artifact = started.body.artifact as string;
  await runFacts(s, artifact, started.body.flowRun as string, runA, ending);
  const restart = (
    person: string,
    body: unknown = { mode: "from-scratch", note: "Use v2." },
    run = runA,
  ) =>
    s.call(
      "POST",
      `/artifacts/${artifact}/execution-runs/${run}/restart`,
      person,
      body,
    );
  const requests = () =>
    s
      .committed()
      .facts.filter(
        (f) =>
          (f as { type?: string }).type === "execution-run.restart-requested",
      );
  return {
    s,
    artifact,
    flowRun: started.body.flowRun as string,
    restart,
    requests,
  };
}

const runsOf = (body: Record<string, unknown>) =>
  body.executionRuns as readonly Record<string, unknown>[];

describe("whether a person may run an execution again", () => {
  test("an ended run offers running again to a person holding a named role, with a reason to everyone else", async () => {
    for (const ending of ["finished", "cancelled"] as const) {
      const { s, artifact } = await setup(ending);
      const caio = await s.call("GET", `/artifacts/${artifact}`, "caio");
      expect(caio.status).toBe(200);
      expect(runsOf(caio.body)).toEqual([
        expect.objectContaining({
          id: runA,
          state: ending,
          execution: { id: "implement", name: "Implement", version: 1 },
          restart: { canRestart: true },
        }),
      ]);
      const ana = await s.call("GET", `/artifacts/${artifact}`, "ana");
      expect(runsOf(ana.body)[0]?.restart).toEqual({
        canRestart: false,
        reason: expect.objectContaining({ code: "role-required" }),
      });
    }
  });

  test("a run going or stopped is not offered", async () => {
    for (const ending of [null, "stopped"] as const) {
      const { s, artifact } = await setup(ending);
      const caio = await s.call("GET", `/artifacts/${artifact}`, "caio");
      expect(runsOf(caio.body)[0]?.restart).toEqual({
        canRestart: false,
        reason: expect.objectContaining({ code: "execution-run-going" }),
      });
    }
  });

  test("an earlier ended run is not offered while a later run goes", async () => {
    const { s, artifact, flowRun } = await setup("cancelled");
    await runFacts(s, artifact, flowRun, runB, null);
    const caio = await s.call("GET", `/artifacts/${artifact}`, "caio");
    expect(runsOf(caio.body).map((r) => r.restart)).toEqual([
      { canRestart: false, reason: expect.objectContaining({}) },
      { canRestart: false, reason: expect.objectContaining({}) },
    ]);
  });

  test("an artifact without execution runs lists none", async () => {
    const s = studio();
    await s.signIn("ana");
    const started = await s.call("POST", "/flow-runs", "ana", {
      flow: "idea",
    });
    const read = await s.call(
      "GET",
      `/artifacts/${started.body.artifact}`,
      "ana",
    );
    expect(read.body.executionRuns).toEqual([]);
  });
});

describe("asking to run an execution again", () => {
  test("a person holding a named role records the request from scratch, with their note and roles", async () => {
    const { s, artifact, restart, requests } = await setup();
    const answer = await restart("caio");
    expect(answer.status).toBe(202);
    expect(answer.body).toEqual({ executionRun: runA, mode: "from-scratch" });
    expect(requests()).toEqual([
      expect.objectContaining({
        producer: "studio",
        actor: { kind: "person", id: "caio" },
        artifact,
        payload: {
          executionRun: runA,
          execution: "implement",
          mode: "from-scratch",
          note: "Use v2.",
          roles: ["engineering", "product"],
        },
      }),
    ]);
    expect(s.work()).toEqual(
      expect.not.arrayContaining([
        expect.objectContaining({ type: "session.run" }),
      ]),
    );
  });

  test("no body means from scratch without a note; a blank note is none", async () => {
    const { restart, requests } = await setup();
    expect((await restart("caio", null)).status).toBe(202);
    expect((await restart("caio", { note: "   " })).status).toBe(202);
    expect(
      requests().map((f) => (f as { payload: { note: unknown } }).payload.note),
    ).toEqual([null, null]);
  });

  test("a person without a named role is refused with 403 and nothing is recorded", async () => {
    const { restart, requests } = await setup();
    const answer = await restart("ana");
    expect(answer.status).toBe(403);
    expect(answer.body.error?.code).toBe("role-required");
    expect(requests()).toEqual([]);
  });

  test("a run going or stopped is refused with 409", async () => {
    for (const ending of [null, "stopped"] as const) {
      const { restart, requests } = await setup(ending);
      const answer = await restart("caio");
      expect(answer.status).toBe(409);
      expect(answer.body.error?.code).toBe("execution-run-going");
      expect(requests()).toEqual([]);
    }
  });

  test("continue is not offered: it is refused with 409", async () => {
    const { restart, requests } = await setup();
    const answer = await restart("caio", { mode: "continue" });
    expect(answer.status).toBe(409);
    expect(answer.body.error?.code).toBe("restart-mode-unavailable");
    expect(requests()).toEqual([]);
  });

  test("an unknown run or artifact is 404, a bad body 400, no session 401", async () => {
    const { s, restart } = await setup();
    expect((await restart("caio", null, absent)).status).toBe(404);
    expect(
      (
        await s.call(
          "POST",
          `/artifacts/${absent}/execution-runs/${runA}/restart`,
          "caio",
          {},
        )
      ).status,
    ).toBe(404);
    expect((await restart("caio", { mode: "later" })).status).toBe(400);
    expect((await restart("caio", { extra: 1 })).status).toBe(400);
    expect((await restart("caio", { note: "x".repeat(10_001) })).status).toBe(
      400,
    );
    expect((await restart(null as unknown as string)).status).toBe(401);
  });

  test("the roles are those the execution names in the workspace now", async () => {
    const { s, restart } = await setup();
    s.workspace.files.executions = [implementFile(["product"])];
    expect((await restart("ana")).status).toBe(202);
    s.workspace.files.executions = [];
    expect((await restart("caio")).status).toBe(403);
  });

  test("the request is projected with the person, never the note", async () => {
    const { s, artifact, restart } = await setup();
    await restart("caio", { note: "secret note" });
    const fact = s
      .committed()
      .facts.find(
        (f) =>
          (f as { type?: string }).type === "execution-run.restart-requested",
      ) as Record<string, unknown>;
    await s.ports.store.transaction(async (tx) => {
      await projectFact(
        s.ports.artifactEvents,
        { ...fact, order: 999 },
        tx,
        s.ports.store,
      );
      return { commit: true, result: null };
    });
    const events = await s.call("GET", `/artifacts/${artifact}/events`, "caio");
    const projected = (events.body.events as Record<string, unknown>[]).at(-1);
    expect(projected).toMatchObject({
      type: "execution-run.restart-requested",
      person: "caio",
      executionRun: runA,
      mode: "from-scratch",
    });
    expect(JSON.stringify(events.body)).not.toContain("secret note");
    const read = await s.call("GET", `/artifacts/${artifact}`, "caio");
    expect(runsOf(read.body)).toHaveLength(1);
    expect(runsOf(read.body)[0]?.state).toBe("cancelled");
  });
});
