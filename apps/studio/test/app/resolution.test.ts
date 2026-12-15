import { expect, test } from "bun:test";
import { projectFact } from "../../src/app/project-fact.ts";
import { studio } from "./harness.ts";

const run = "00000000-0000-4000-8000-0000000000a1";

test("only one authorized resolution is recorded under concurrent requests", async () => {
  const s = studio();
  s.workspace.files.executions = [
    {
      file: "implement.yaml",
      content: {
        parsed: { id: "implement", restart: { roles: ["engineering"] } },
      },
    },
  ];
  await s.signIn("ana");
  await s.signIn("caio");
  const started = await s.call("POST", "/flow-runs", "caio", { flow: "idea" });
  const artifact = String(started.body.artifact);
  await s.ports.store.transaction(async (tx) => {
    for (const fact of [
      {
        type: "execution-run.started",
        payload: { executionRun: run, execution: { id: "implement" } },
      },
      {
        type: "execution-run.stopped",
        payload: { executionRun: run, kind: "merge-unknown" },
      },
    ])
      tx.state.facts.push({ ...fact, artifact });
    return { commit: true, result: null };
  });
  const path = `/artifacts/${artifact}/execution-runs/${run}/resolve`;
  expect(
    (await s.call("POST", `/artifacts/${artifact}/archive`, "caio")).status,
  ).toBe(409);
  expect(
    (
      await s.call(
        "POST",
        `/artifacts/${artifact}/execution-runs/${run}/restart`,
        "caio",
        {},
      )
    ).status,
  ).toBe(409);
  expect((await s.call("POST", path, "ana", { note: "fixed" })).status).toBe(
    403,
  );
  expect((await s.call("POST", path, "caio", { note: " " })).status).toBe(400);
  const answers = await Promise.all([
    s.call("POST", path, "caio", { note: "fixed" }),
    s.call("POST", path, "caio", { note: "fixed" }),
  ]);
  expect(answers.map((answer) => answer.status).sort()).toEqual([202, 409]);
  expect(
    s
      .committed()
      .facts.filter(
        (fact) => fact.type === "execution-run.resolution-requested",
      ),
  ).toHaveLength(1);
  expect(
    (await s.call("POST", `/artifacts/${artifact}/archive`, "caio")).status,
  ).toBe(409);
  expect(
    (
      await s.call(
        "POST",
        `/artifacts/${artifact}/execution-runs/${run}/restart`,
        "caio",
        {},
      )
    ).status,
  ).toBe(409);
  await s.ports.store.transaction(async (tx) => {
    tx.state.facts.push({
      artifact,
      type: "execution-run.resolved",
      payload: { executionRun: run },
    });
    tx.state.readerPositions.set("orchestrator", tx.state.facts.length);
    return { commit: true, result: null };
  });
  expect(
    (await s.call("POST", `/artifacts/${artifact}/archive`, "caio")).status,
  ).toBe(204);
  expect(
    (await s.call("POST", `/artifacts/${artifact}/unarchive`, "caio")).status,
  ).toBe(204);
  await s.ports.store.transaction(async (tx) => {
    for (const [order, type] of [
      [100, "execution-run.started"],
      [101, "execution-run.stopped"],
      [102, "execution-run.resolved"],
    ] as const) {
      await projectFact(
        s.ports.artifactEvents,
        {
          order,
          type,
          artifact,
          time: "2026-12-14T00:00:00Z",
          payload: {
            executionRun: run,
            execution: { id: "implement", name: "Implement", version: 1 },
            kind: "merge-unknown",
          },
        },
        tx,
        s.ports.store,
      );
    }
    return { commit: true, result: null };
  });
  expect(
    (
      await s.call(
        "POST",
        `/artifacts/${artifact}/execution-runs/${run}/restart`,
        "caio",
        {},
      )
    ).status,
  ).toBe(202);
});
