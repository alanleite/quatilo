// Archiving an artifact through the API, on Studio's fakes
// (specs/037-artifact-archive): the acceptance examples of the spec.
import { expect, test } from "bun:test";
import { comment, reactTo, setArchived } from "../../src/app/operations.ts";
import { projectFact } from "../../src/app/project-fact.ts";
import { ideaAtShape, shapedFields, studio } from "./harness.ts";

type S = ReturnType<typeof studio>;

/** An artifact whose idea flow run recorded a version, commented, then finished. */
async function finishedArtifact(s: S) {
  const { artifact, flowRun } = await ideaAtShape(s);
  const item = s.work()[0]?.event.id as string;
  await s.endItem(item, {
    kind: "completed",
    files: { "fields.json": shapedFields() },
  });
  expect(
    (
      await s.call(
        "POST",
        `/flow-runs/${flowRun}/steps/shape/comments`,
        "ana",
        {
          version: 1,
          field: "problem",
          text: "Looks right",
        },
      )
    ).status,
  ).toBe(201);
  // The flow run ends as its last step would end it.
  await s.ports.store.transaction(async (tx) => {
    await s.ports.store.apply(tx, artifact, [
      {
        kind: "set-flow-run",
        id: flowRun,
        state: "finished",
        currentStep: 0,
        finishedAt: "2026-12-10T00:00:00.000Z",
      },
      { kind: "set-artifact-run", artifact, flowRun: null },
    ]);
    return { commit: true, result: null };
  });
  return { artifact, flowRun };
}

const ids = (body: Record<string, unknown>) =>
  (body.artifacts as { id: string }[]).map((a) => a.id);

test("an archived waiting flow refuses changes until it is restored", async () => {
  const s = studio();
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const { artifact, flowRun } = started.body as {
    artifact: string;
    flowRun: string;
  };
  expect(
    (await s.call("POST", `/artifacts/${artifact}/archive`, "ana")).status,
  ).toBe(204);
  const input = `/flow-runs/${flowRun}/steps/describe/inputs/idea`;
  const refused = await s.call("PUT", input, "ana", { version: 1, value: "x" });
  expect(refused.body.error?.code).toBe("artifact-archived");
  expect(
    (await s.call("PUT", `/artifacts/${artifact}/title`, "ana", { title: "x" }))
      .body.error?.code,
  ).toBe("artifact-archived");
  const at = { person: "ana", flowRun, step: "describe", version: 1 };
  expect(
    await comment(s.ports, { ...at, field: "idea", text: "note" }),
  ).toMatchObject({ code: "artifact-archived" });
  expect(await reactTo(s.ports, { ...at, kind: "approve" })).toMatchObject({
    code: "artifact-archived",
  });
  expect(
    (await s.call("POST", `/artifacts/${artifact}/unarchive`, "ana")).status,
  ).toBe(204);
  expect(
    (await s.call("PUT", input, "ana", { version: 1, value: "x" })).status,
  ).toBe(204);
  expect(
    (await s.call("PUT", `/artifacts/${artifact}/title`, "ana", { title: "x" }))
      .status,
  ).toBe(204);
  expect(
    await comment(s.ports, { ...at, field: "idea", text: "note" }),
  ).not.toHaveProperty("code");
  expect(await reactTo(s.ports, { ...at, kind: "approve" })).toMatchObject({
    code: "inputs-require-review",
  });
});

test("an execution stopped for a person blocks archiving", async () => {
  const s = studio();
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const artifact = started.body.artifact as string;
  await s.ports.store.transaction(async (tx) => {
    tx.state.facts.push(
      {
        artifact,
        type: "execution-run.started",
        payload: { executionRun: "run" },
      },
      {
        artifact,
        type: "execution-run.stopped",
        payload: { executionRun: "run" },
      },
    );
    return { commit: true, result: null };
  });
  const answer = await s.call("POST", `/artifacts/${artifact}/archive`, "ana");
  expect(answer.body.error?.code).toBe("artifact-busy");
});

test("an archived artifact does not offer restarting an ended execution", async () => {
  const s = studio();
  s.workspace.files.executions = [
    {
      file: "implement.yaml",
      content: {
        parsed: {
          version: 1,
          id: "implement",
          name: "Implement",
          restart: { roles: ["product"] },
          steps: [],
        },
      },
    },
  ];
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const artifact = started.body.artifact as string;
  const executionRun = crypto.randomUUID();
  await s.ports.store.transaction(async (tx) => {
    for (const [order, type] of [
      [1, "execution-run.started"],
      [2, "execution-run.cancelled"],
    ] as const)
      await projectFact(
        s.ports.artifactEvents,
        {
          order,
          type,
          artifact,
          flowRun: started.body.flowRun,
          time: "2026-12-10T10:00:00Z",
          actor: { kind: "component", id: "orchestrator" },
          payload: {
            executionRun,
            execution: { id: "implement", name: "Implement", version: 1 },
            kind: "failed",
            merged: [],
            need: null,
          },
        },
        tx,
        s.ports.store,
      );
    return { commit: true, result: null };
  });
  expect(
    (await s.call("POST", `/artifacts/${artifact}/archive`, "ana")).status,
  ).toBe(204);
  const read = await s.call("GET", `/artifacts/${artifact}`, "ana");
  expect(read.body.executionRuns).toMatchObject([
    {
      restart: { canRestart: false, reason: { code: "artifact-archived" } },
    },
  ]);
});

test("an archived artifact leaves the default list for the archived one, and comes back intact", async () => {
  const s = studio();
  await s.signIn("ana");
  await s.signIn("caio");
  const { artifact, flowRun } = await finishedArtifact(s);
  const before = (await s.call("GET", `/artifacts/${artifact}`, "ana")).body;
  const step = (await s.call("GET", `/flow-runs/${flowRun}/steps/shape`, "ana"))
    .body;
  expect(before).toMatchObject({ archived: false, archivedAt: null });

  const archive = `/artifacts/${artifact}/archive`;
  const revision = await s.ports.store.collectionRevision();
  expect((await s.call("POST", archive, "ana")).status).toBe(204);
  expect(await s.ports.store.collectionRevision()).toBe(revision + 1);
  expect(ids((await s.call("GET", "/artifacts", "ana")).body)).toEqual([]);
  expect(ids((await s.call("GET", "/v1/artifacts", "ana")).body)).toEqual([]);
  expect(
    ids((await s.call("GET", "/v1/artifacts?archive=archived", "ana")).body),
  ).toEqual([artifact]);
  expect(
    ids((await s.call("GET", "/v1/artifacts?archive=all", "ana")).body),
  ).toEqual([artifact]);
  expect(
    ids((await s.call("GET", "/artifacts?archived=true", "caio")).body),
  ).toEqual([artifact]);
  const archived = (await s.call("GET", `/artifacts/${artifact}`, "caio")).body;
  expect(archived).toMatchObject({
    archived: true,
    archivedAt: s.clock.clock.now(),
    archivedBy: "ana",
  });

  expect(
    (await s.call("POST", `/artifacts/${artifact}/unarchive`, "caio")).status,
  ).toBe(204);
  expect(await s.ports.store.collectionRevision()).toBe(revision + 2);
  expect(ids((await s.call("GET", "/artifacts", "ana")).body)).toEqual([
    artifact,
  ]);
  expect(
    ids((await s.call("GET", "/artifacts?archived=true", "ana")).body),
  ).toEqual([]);
  expect((await s.call("GET", `/artifacts/${artifact}`, "ana")).body).toEqual(
    before,
  );
  expect(
    (await s.call("GET", `/flow-runs/${flowRun}/steps/shape`, "ana")).body,
  ).toEqual(step);
});

test("archiving is refused while a flow run is going, and the artifact stays listed", async () => {
  const s = studio();
  await s.signIn("ana");
  const { artifact } = await ideaAtShape(s);
  const refused = await s.call("POST", `/artifacts/${artifact}/archive`, "ana");
  expect(refused.status).toBe(409);
  expect(refused.body.error).toMatchObject({
    code: "artifact-busy",
    message: expect.stringContaining("work or processing"),
  });
  expect(ids((await s.call("GET", "/artifacts", "ana")).body)).toEqual([
    artifact,
  ]);
  expect(
    s.committed().facts.filter((f) => f.type === "artifact.archived"),
  ).toEqual([]);
});

test("archiving needs a signed-in person and an artifact", async () => {
  const s = studio();
  await s.signIn("ana");
  const { artifact } = await finishedArtifact(s);
  expect(
    (await s.call("POST", `/artifacts/${artifact}/archive`, null)).status,
  ).toBe(401);
  expect((await s.call("GET", "/artifacts?archived=true", null)).status).toBe(
    401,
  );
  const missing = "00000000-0000-4000-8000-00000000ffff";
  expect(
    (await s.call("POST", `/artifacts/${missing}/archive`, "ana")).status,
  ).toBe(404);
  expect(
    (await s.call("POST", `/artifacts/${missing}/unarchive`, "ana")).status,
  ).toBe(404);
  expect(
    (await s.call("POST", `/artifacts/${artifact}/unarchive`, "ana")).body.error
      ?.code,
  ).toBe("artifact-not-archived");
  expect(
    (await s.call("POST", `/artifacts/${artifact}/archive`, "ana")).status,
  ).toBe(204);
  expect(
    (await s.call("POST", `/artifacts/${artifact}/archive`, "ana")).body.error
      ?.code,
  ).toBe("artifact-archived");
});

test("a flow cannot start on an archived artifact", async () => {
  const s = studio();
  await s.signIn("ana");
  const { artifact } = await finishedArtifact(s);
  await s.call("POST", `/artifacts/${artifact}/archive`, "ana");
  const refused = await s.call("POST", "/flow-runs", "ana", {
    flow: "review",
    artifact,
  });
  expect(refused.status).toBe(409);
  expect(refused.body.error?.code).toBe("artifact-archived");
  const read = (await s.call("GET", `/artifacts/${artifact}`, "ana")).body;
  expect(read.startable).toContainEqual(
    expect.objectContaining({
      id: "review",
      canStart: false,
      reason: expect.objectContaining({ code: "artifact-archived" }),
    }),
  );
});

test("each archive and unarchive records who and when, and the activity shows it", async () => {
  const s = studio();
  await s.signIn("ana");
  await s.signIn("caio");
  const { artifact } = await finishedArtifact(s);
  await s.call("POST", `/artifacts/${artifact}/archive`, "ana");
  await s.call("POST", `/artifacts/${artifact}/unarchive`, "caio");
  const facts = s
    .committed()
    .facts.filter(
      (f) => f.type === "artifact.archived" || f.type === "artifact.unarchived",
    );
  expect(facts).toMatchObject([
    {
      type: "artifact.archived",
      artifact,
      actor: { kind: "person", id: "ana" },
      time: s.clock.clock.now(),
      payload: {},
    },
    {
      type: "artifact.unarchived",
      artifact,
      actor: { kind: "person", id: "caio" },
      payload: {},
    },
  ]);
  await s.ports.store.transaction(async (tx) => {
    for (const [index, fact] of facts.entries())
      await projectFact(
        s.ports.artifactEvents,
        { ...fact, order: 100 + index },
        tx,
        s.ports.store,
      );
    return { commit: true, result: null };
  });
  const events = (await s.call("GET", `/artifacts/${artifact}/events`, "ana"))
    .body.events as Record<string, unknown>[];
  expect(
    events.filter((e) => String(e.type).startsWith("artifact.")),
  ).toMatchObject([
    { type: "artifact.archived", person: "ana", artifact },
    { type: "artifact.unarchived", person: "caio", artifact },
  ]);
});

test("a failed fact write rolls the archive back", async () => {
  const s = studio();
  await s.signIn("ana");
  const { artifact } = await finishedArtifact(s);
  const broken = {
    ...s.ports,
    facts: {
      ...s.ports.facts,
      write: async () => {
        throw new Error("fact failed");
      },
    },
  };
  await expect(setArchived(broken, artifact, "ana", true)).rejects.toThrow(
    "fact failed",
  );
  expect(
    (await s.call("GET", `/artifacts/${artifact}`, "ana")).body.archived,
  ).toBe(false);
  expect(ids((await s.call("GET", "/artifacts", "ana")).body)).toEqual([
    artifact,
  ]);
});
