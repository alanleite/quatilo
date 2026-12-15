import { expect, test } from "bun:test";
import { handleRequest } from "../../src/app/handle-request.ts";
import { projectFact } from "../../src/app/project-fact.ts";
import { studio } from "./harness.ts";

test("artifact event API authenticates and isolates the permitted history", async () => {
  const s = studio();
  await s.signIn("ana");
  const one = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const two = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const artifact = one.body.artifact as string;
  const other = two.body.artifact as string;
  const base = {
    order: 1,
    type: "version.approved",
    time: "2026-12-08T10:00:00Z",
    artifact,
    flowRun: one.body.flowRun,
    actor: { kind: "person", id: "ana" },
    payload: { step: "idea", number: 1, snapshot: { secret: "never" } },
  };
  await s.ports.store.transaction(async (tx) => {
    await projectFact(s.ports.artifactEvents, base, tx, s.ports.store);
    await projectFact(
      s.ports.artifactEvents,
      { ...base, type: "run.validated", order: 2 },
      tx,
      s.ports.store,
    );
    await projectFact(
      s.ports.artifactEvents,
      { ...base, artifact: other, order: 3 },
      tx,
      s.ports.store,
    );
    return { commit: true, result: null };
  });
  expect(
    (await s.call("GET", `/artifacts/${artifact}/events`, null)).status,
  ).toBe(401);
  const answer = await s.call("GET", `/artifacts/${artifact}/events`, "ana");
  expect(answer.status).toBe(200);
  expect(answer.body.position).toBe("1");
  expect(answer.body.events).toEqual([
    {
      position: "1",
      type: "version.approved",
      time: base.time,
      artifact,
      flowRun: one.body.flowRun,
      person: "ana",
      step: "idea",
      number: 1,
    },
  ]);
  expect(JSON.stringify(answer.body)).not.toContain("never");
  const absent = "00000000-0000-4000-8000-000000000099";
  expect(
    (await s.call("GET", `/artifacts/${absent}/events`, "ana")).status,
  ).toBe(404);
  const invalid = await handleRequest(s.ports, {
    method: "GET",
    path: `/artifacts/${artifact}/events/stream`,
    authorization: null,
    body: undefined,
    after: "-1",
  });
  expect("status" in invalid && invalid.status).toBe(401);
});

test("Runner PR facts are shown on the artifact identified by their flow run", async () => {
  const s = studio();
  await s.signIn("ana");
  const created = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const artifact = created.body.artifact as string;
  await s.ports.store.transaction(async (tx) => {
    await s.ports.artifactEvents.save(tx, {
      position: "1",
      type: "execution-step.started",
      time: "2026-12-09T09:59:00Z",
      artifact,
      workItem: "work",
      executionRun: "execution",
    });
    await projectFact(
      s.ports.artifactEvents,
      {
        type: "run.pull-request-ready",
        order: 2,
        time: "2026-12-09T10:00:00Z",
        flowRun: created.body.flowRun,
        payload: {
          runId: "work",
          attempt: 1,
          service: "api",
          number: 12,
          url: "https://github.com/a/b/pull/12",
          opened: true,
        },
      },
      tx,
      s.ports.store,
    );
    return { commit: true, result: null };
  });
  const answer = await s.call("GET", `/artifacts/${artifact}/events`, "ana");
  expect(
    (answer.body.events as Record<string, unknown>[]).filter(
      (event) => event.type === "run.pull-request-ready",
    ),
  ).toMatchObject([
    {
      type: "run.pull-request-ready",
      artifact,
      service: "api",
      runId: "work",
      executionRun: "execution",
      number: 12,
      url: "https://github.com/a/b/pull/12",
    },
  ]);
});

test("a late Runner PR fact does not change an archived artifact", async () => {
  const s = studio();
  await s.signIn("ana");
  const created = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const artifact = created.body.artifact as string;
  expect(
    (await s.call("POST", `/artifacts/${artifact}/archive`, "ana")).status,
  ).toBe(204);
  await s.ports.store.transaction(async (tx) => {
    await projectFact(
      s.ports.artifactEvents,
      {
        type: "run.pull-request-ready",
        order: 2,
        time: "2026-12-09T10:00:00Z",
        flowRun: created.body.flowRun,
        payload: {
          runId: "work",
          attempt: 1,
          service: "api",
          number: 12,
          url: "https://github.com/a/b/pull/12",
          opened: true,
        },
      },
      tx,
      s.ports.store,
    );
    return { commit: true, result: null };
  });
  const answer = await s.call("GET", `/artifacts/${artifact}/events`, "ana");
  expect(answer.body.events).toMatchObject([
    { type: "run.pull-request-ready" },
  ]);
});

test("PR projection does not invent links and replay does not duplicate events", async () => {
  const s = studio();
  await s.signIn("ana");
  const created = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const artifact = created.body.artifact as string;
  const fact = {
    type: "run.pull-request-ready",
    order: 3,
    time: "2026-12-09T10:00:00Z",
    flowRun: created.body.flowRun,
    payload: {
      runId: "work",
      service: "api",
      number: 12,
      url: "https://example.com/pr/12",
      opened: true,
    },
  };
  await s.ports.store.transaction(async (tx) => {
    await s.ports.artifactEvents.save(tx, {
      position: "1",
      type: "execution-step.started",
      artifact: "another",
      workItem: "work",
      executionRun: "wrong",
    });
    await projectFact(s.ports.artifactEvents, fact, tx, s.ports.store);
    await projectFact(s.ports.artifactEvents, fact, tx, s.ports.store);
    return { commit: true, result: null };
  });
  const answer = await s.call("GET", `/artifacts/${artifact}/events`, "ana");
  const events = answer.body.events as Record<string, unknown>[];
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    type: "run.pull-request-ready",
    runId: "work",
  });
  expect(events[0]).not.toHaveProperty("executionRun");
});
