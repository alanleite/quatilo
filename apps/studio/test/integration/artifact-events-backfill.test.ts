import { expect, test } from "bun:test";
import {
  createReader,
  postgresFactStore,
  systemClock,
} from "@quatilo/fact-log";
import { createLogFacts } from "../../src/adapters/log-facts.ts";
import { createPostgresArtifactEvents } from "../../src/adapters/postgres-artifact-events.ts";
import { createPostgresStudioStore } from "../../src/adapters/postgres-studio-store.ts";
import { projectFact } from "../../src/app/project-fact.ts";
import { pool, recreate, urlAs } from "./setup.ts";
import {
  fixtureWorkspace,
  removeFolder,
  startStudio,
  waitFor,
} from "./studio-process.ts";

const sql = pool(urlAs("studio"));

test("the projection reader backfills previously committed facts and resumes without duplicates", async () => {
  await recreate();
  const artifact = "00000000-0000-4000-8000-000000000001";
  const store = createPostgresStudioStore(sql);
  const events = createPostgresArtifactEvents(sql);
  await store.transaction(async (tx) => {
    await createLogFacts(sql).write(tx, [
      {
        id: "00000000-0000-4000-8000-000000000002",
        type: "flow-run.started",
        version: 1,
        time: "2026-12-08T10:00:00Z",
        producer: "studio",
        actor: { kind: "person", id: "ana" },
        artifact,
        flowRun: "00000000-0000-4000-8000-000000000003",
        payload: { flow: { id: "idea", name: "Idea", version: 1 } },
      },
    ]);
    return { commit: true, result: null };
  });
  const reader = () =>
    createReader(postgresFactStore(sql), systemClock, {
      name: "studio-artifact-events",
      pollIntervalMs: 10,
      handle: (fact, tx) =>
        projectFact(
          events,
          fact as unknown as Readonly<Record<string, unknown>>,
          tx,
          store,
        ),
    });
  const first = reader();
  const running = first.run();
  try {
    for (
      let attempt = 0;
      attempt < 100 && (await events.after(artifact, "0")).length === 0;
      attempt++
    )
      await Bun.sleep(10);
    expect(await events.after(artifact, "0")).toHaveLength(1);
  } finally {
    await first.stop();
    await running;
  }
  const next = reader();
  const restarting = next.run();
  try {
    await Bun.sleep(30);
    expect(await events.after(artifact, "0")).toHaveLength(1);
  } finally {
    await next.stop();
    await restarting;
  }
});

test("a revoked token stops receiving events on an already open stream", async () => {
  await recreate();
  const workspace = fixtureWorkspace();
  const studio = await startStudio(workspace);
  try {
    await studio.signIn("ana");
    const started = await studio.call("POST", "/flow-runs", "ana", {
      flow: "idea",
    });
    expect(started.status).toBe(201);
    const artifact = String(started.body.artifact);
    const flowRun = String(started.body.flowRun);
    const events = createPostgresArtifactEvents(sql);
    const history = await waitFor(
      () => events.after(artifact, "0"),
      (items) => items.length >= 2,
    );
    const position = String(history.at(-1)?.position);
    const response = await fetch(
      `${studio.base}/artifacts/${artifact}/events/stream?after=${position}`,
      {
        headers: { authorization: `Bearer ${studio.tokens.get("ana")}` },
        signal: AbortSignal.timeout(5000),
      },
    );
    expect(response.status).toBe(200);
    const reader = response.body?.getReader();
    if (!reader) throw new Error("no stream");
    expect(new TextDecoder().decode((await reader.read()).value)).toContain(
      ": connected",
    );
    expect(
      (await studio.changePassword("ana", "another-long-password")).code,
    ).toBe(0);
    const store = createPostgresStudioStore(sql);
    await store.transaction(async (tx) => {
      await createLogFacts(sql).write(tx, [
        {
          id: crypto.randomUUID(),
          type: "flow-run.finished",
          version: 1,
          time: new Date().toISOString(),
          producer: "studio",
          actor: { kind: "person", id: "ana" },
          artifact,
          flowRun,
          payload: { flow: "idea" },
        },
      ]);
      return { commit: true, result: null };
    });
    await waitFor(
      () => events.after(artifact, position),
      (items) => items.length > 0,
    );
    const next = await reader.read();
    expect(next.done).toBe(true);
  } finally {
    await studio.stop();
    removeFolder(workspace);
  }
}, 15_000);
