import { afterAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  isFactWriteRefused,
  postgresFactStore,
  writeFacts,
} from "@quatilo/fact-log";
import { admin, recreate } from "./setup.ts";
import {
  fixtureWorkspace,
  removeFolder,
  startStudio,
  waitFor,
} from "./studio-process.ts";

const workspace = fixtureWorkspace();
const sql = admin();
let studio: Awaited<ReturnType<typeof startStudio>> | undefined;
afterAll(async () => {
  await studio?.stop();
  removeFolder(workspace);
});

test("a stopped run is projected, listed for its role, and resolved once", async () => {
  await recreate();
  mkdirSync(join(workspace, "executions"), { recursive: true });
  writeFileSync(
    join(workspace, "executions/implement.yaml"),
    "id: implement\nrestart:\n  roles: [engineering]\n",
  );
  studio = await startStudio(workspace);
  await studio.signIn("dan");
  await studio.signIn("bea");
  const created = await studio.call("POST", "/flow-runs", "dan", {
    flow: "review",
  });
  const artifact = String(created.body.artifact);
  const flowRun = String(created.body.flowRun);
  const run = crypto.randomUUID();
  const base = {
    version: 1,
    time: new Date().toISOString(),
    producer: "orchestrator",
    actor: { kind: "component", id: "orchestrator" },
    artifact,
    flowRun,
  };
  const facts = postgresFactStore(sql);
  const revision = async () =>
    Number(
      (
        await sql<
          { revision: string }[]
        >`select revision from quatilo.artifact_collection_revision`
      )[0]?.revision,
    );
  const before = await revision();
  const append = async (events: unknown[]) => {
    const result = await sql.begin(async (tx) => writeFacts(facts, tx, events));
    if (isFactWriteRefused(result)) throw new Error(JSON.stringify(result));
  };
  await append([
    {
      ...base,
      id: crypto.randomUUID(),
      type: "execution-run.started",
      payload: {
        executionRun: run,
        execution: { id: "implement", name: "Implement", version: 1 },
        branch: "quatilo/test",
        cause: { kind: "listener", listener: "test" },
      },
    },
    {
      ...base,
      id: crypto.randomUUID(),
      type: "execution-run.stopped",
      payload: {
        executionRun: run,
        kind: "merge-unknown",
        reason: "Check the code host.",
        merged: [],
      },
    },
  ]);
  const query = "/v1/artifacts?executionStopped=true&needsMe=true";
  await waitFor(
    async () => (await studio?.call("GET", query, "bea"))?.body.artifacts,
    (items) => Array.isArray(items) && items.length === 1,
  );
  expect((await studio.call("GET", query, "bea")).body.artifacts).toMatchObject(
    [
      {
        stoppedExecutions: [
          {
            executionRun: run,
            kind: "merge-unknown",
            reason: "Check the code host.",
          },
        ],
      },
    ],
  );
  expect(await revision()).toBe(before + 1);
  expect((await studio.call("GET", query, "dan")).body.artifacts).toEqual([]);
  const path = `/artifacts/${artifact}/execution-runs/${run}/resolve`;
  expect(
    (await studio.call("POST", path, "dan", { note: "Checked." })).status,
  ).toBe(403);
  const answers = await Promise.all([
    studio.call("POST", path, "bea", { note: "Checked." }),
    studio.call("POST", path, "bea", { note: "Checked." }),
  ]);
  expect(answers.map((answer) => answer.status).sort()).toEqual([202, 409]);
  await waitFor(
    async () =>
      (await studio?.call("GET", `/artifacts/${artifact}`, "bea"))?.body
        .executionRuns,
    (runs) =>
      Array.isArray(runs) &&
      runs.some((item) => item.resolutionPending === true),
  );
  const request = (
    await facts.transaction(async (tx) => ({
      commit: false,
      result: await facts.ofArtifact(tx, artifact),
    }))
  ).find((fact) => fact.type === "execution-run.resolution-requested");
  expect(request).toBeDefined();
  await append([
    {
      ...base,
      id: crypto.randomUUID(),
      type: "execution-run.resolved",
      causedBy: request?.id,
      payload: { executionRun: run, request: request?.id },
    },
  ]);
  await waitFor(
    async () => (await studio?.call("GET", query, "bea"))?.body.artifacts,
    (items) => Array.isArray(items) && items.length === 0,
  );
  expect(await revision()).toBe(before + 3);
  expect(
    (
      await studio.call(
        "POST",
        `/artifacts/${artifact}/execution-runs/${run}/restart`,
        "bea",
        {},
      )
    ).status,
  ).toBe(202);
}, 30_000);
