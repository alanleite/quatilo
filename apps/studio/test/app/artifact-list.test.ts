import { expect, test } from "bun:test";
import { handleRequest } from "../../src/app/handle-request.ts";
import { reviewYaml } from "../../src/testing/fixtures.ts";
import { studio } from "./harness.ts";

test("needs me includes a rollout hold for its restart roles until the run resumes", async () => {
  const s = studio();
  await s.signIn("ana");
  await s.signIn("bea");
  s.workspace.files.executions = [
    {
      file: "implement.yaml",
      content: {
        parsed: { id: "implement", restart: { roles: ["engineering"] } },
      },
    },
  ];
  s.workspace.files.flows = [
    {
      file: "review.yaml",
      content: {
        parsed: {
          ...reviewYaml,
          steps: [
            {
              ...reviewYaml.steps[0],
              skills: undefined,
              rule: { minPeople: 1 },
            },
          ],
        },
      },
    },
  ];
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "review" });
  expect(
    (
      await s.call(
        "POST",
        `/flow-runs/${started.body.flowRun}/steps/spec/reactions`,
        "ana",
        { version: 1, reaction: "approve" },
      )
    ).body,
  ).toEqual({ state: "finished" });
  const artifact = started.body.artifact as string;
  const executionRun = "10000000-0000-4000-8000-000000000001";
  const event = { artifact, executionRun, time: "2026-12-14T10:00:00Z" };
  const project = (
    position: string,
    type: string,
    payload: Record<string, unknown> = {},
  ) =>
    s.ports.store.transaction(async (tx) => {
      await s.ports.artifactEvents.save(tx, {
        ...event,
        position,
        type,
        ...payload,
      });
      return { commit: true, result: null };
    });
  await project("100", "execution-run.started", {
    execution: { id: "implement", name: "Implement", version: 1 },
  });
  await project("101", "execution-rollout.wait-changed", {
    pending: {
      kind: "resource-check",
      reason: "a required rollout resource is absent",
    },
  });
  for (const [person, number] of [
    ["ana", 0],
    ["bea", 1],
  ] as const)
    expect(
      (await s.call("GET", "/v1/artifacts?needsMe=true", person)).body
        .artifacts,
    ).toHaveLength(number);
  expect(
    (await s.call("GET", `/artifacts/${artifact}`, "bea")).body.executionRuns,
  ).toMatchObject([
    {
      state: "stopped",
      canResolve: true,
      rolloutWait: {
        kind: "resource-check",
        reason: "a required rollout resource is absent",
      },
    },
  ]);
  expect(
    (await s.call("GET", "/v1/artifacts?executionStopped=true", "bea")).body
      .artifacts,
  ).toHaveLength(1);
  await project("102", "execution-rollout.wait-changed", { pending: null });
  expect(
    (await s.call("GET", "/v1/artifacts?needsMe=true", "bea")).body.artifacts,
  ).toEqual([]);
  expect(
    (await s.call("GET", "/v1/artifacts?executionStopped=true", "bea")).body
      .artifacts,
  ).toEqual([]);
  expect(
    (await s.call("GET", `/artifacts/${artifact}`, "bea")).body.executionRuns,
  ).toMatchObject([{ state: "going", endedAt: null }]);
});

test("versioned list is authenticated, bounded and leaves legacy list intact", async () => {
  const s = studio();
  expect((await s.call("GET", "/v1/artifacts", null)).status).toBe(401);
  await s.signIn("ana");
  const first = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  expect(first.status).toBe(201);
  const list = await s.call("GET", "/v1/artifacts?limit=1", "ana");
  expect(list.status).toBe(200);
  expect(list.body.artifacts).toHaveLength(1);
  expect(JSON.stringify(list.body)).not.toContain("hash");
  expect(
    (
      await s.call(
        "GET",
        "/v1/artifacts?updatedSince=2000-01-01T00%3A00%3A00Z",
        "ana",
      )
    ).body.artifacts,
  ).toHaveLength(1);
  expect(
    (
      await s.call(
        "GET",
        "/v1/artifacts?updatedSince=2999-01-01T00%3A00%3A00Z",
        "ana",
      )
    ).body.artifacts,
  ).toEqual([]);
  expect(
    (await s.call("GET", "/artifacts", "ana")).body.artifacts,
  ).toHaveLength(1);
});

test("versioned list refuses malformed and repeated parameters", async () => {
  const s = studio();
  await s.signIn("ana");
  for (const query of [
    "limit=0",
    "limit=101",
    "limit=1&limit=2",
    "step=shape",
    "cursor=invalid",
    "archive=bad",
    "unknown=yes",
    "updatedSince=not-time",
    "updatedSince=2026-02-30T12:00:00Z",
  ])
    expect((await s.call("GET", `/v1/artifacts?${query}`, "ana")).status).toBe(
      400,
    );
});

test("a full page continues without skipping a matching artifact", async () => {
  const s = studio();
  await s.signIn("ana");
  const first = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const second = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const page = await s.call("GET", "/v1/artifacts?flow=idea&limit=1", "ana");
  const next = page.body.nextCursor as string;
  expect(next).toBeTruthy();
  const following = await s.call(
    "GET",
    `/v1/artifacts?flow=idea&limit=1&cursor=${encodeURIComponent(next)}`,
    "ana",
  );
  const seen = [
    ...(page.body.artifacts as { id: string }[]),
    ...(following.body.artifacts as { id: string }[]),
  ]
    .map((item) => item.id)
    .toSorted();
  expect(seen).toEqual(
    [first.body.artifact as string, second.body.artifact as string].toSorted(),
  );
  expect(
    (
      await s.call(
        "GET",
        `/v1/artifacts?flow=review&limit=1&cursor=${encodeURIComponent(next)}`,
        "ana",
      )
    ).status,
  ).toBe(400);
});

test.each([500, 501])(
  "a short page can continue after scanning %i candidates",
  async (count) => {
    const s = studio();
    await s.signIn("ana");
    await s.ports.store.transaction(async (tx) => {
      for (let index = 0; index < count; index++) {
        const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
        await s.ports.store.apply(tx, id, [
          {
            kind: "insert-artifact",
            id,
            createdBy: "ana",
            createdAt: "2026-12-13T10:00:00.000000Z",
          },
        ]);
      }
      return { commit: true, result: null };
    });
    const first = await s.call("GET", "/v1/artifacts?needsMe=true", "ana");
    expect(first.body.artifacts).toEqual([]);
    expect(typeof first.body.nextCursor).toBe("string");
    const second = await s.call(
      "GET",
      `/v1/artifacts?needsMe=true&cursor=${encodeURIComponent(first.body.nextCursor as string)}`,
      "ana",
    );
    expect(second.body.artifacts).toEqual([]);
    expect(second.body.nextCursor).toBeNull();
  },
);

test("needsMe uses current roles without signalling a role file change", async () => {
  const s = studio();
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "review" });
  expect(started.status).toBe(201);
  const query = "/v1/artifacts?flow=review&step=spec&needsMe=true";
  expect((await s.call("GET", query, "ana")).body.artifacts).toHaveLength(1);
  const revision = await s.ports.store.collectionRevision();
  s.roles.set({ ana: [] });
  expect((await s.call("GET", query, "ana")).body.artifacts).toEqual([]);
  expect(await s.ports.store.collectionRevision()).toBe(revision);
});

test("needsMe includes a stopped execution only for its restart roles until resolved", async () => {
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
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "review" });
  const artifact = String(started.body.artifact);
  s.roles.set({ ana: [], caio: ["engineering"] });
  const before = await s.ports.store.collectionRevision();
  await s.ports.store.transaction(async (tx) => {
    await s.ports.artifactEvents.save(tx, {
      position: "100",
      artifact,
      type: "execution-run.started",
      executionRun: "run",
      execution: { id: "implement" },
      time: "2026-12-14T00:00:00Z",
    });
    await s.ports.artifactEvents.save(tx, {
      position: "101",
      artifact,
      type: "execution-run.stopped",
      executionRun: "run",
      kind: "merge-unknown",
      reason: "Check the code host.",
      time: "2026-12-14T00:00:01Z",
    });
    return { commit: true, result: null };
  });
  expect(await s.ports.store.collectionRevision()).toBe(before + 1);
  expect(
    (await s.call("GET", "/v1/artifacts?needsMe=true", "ana")).body.artifacts,
  ).toEqual([]);
  expect(
    (await s.call("GET", "/v1/artifacts?needsMe=true", "caio")).body.artifacts,
  ).toHaveLength(1);
  expect(
    (await s.call("GET", "/v1/artifacts?executionStopped=true", "caio")).body
      .artifacts,
  ).toMatchObject([
    {
      stoppedExecutions: [
        {
          executionRun: "run",
          kind: "merge-unknown",
          reason: "Check the code host.",
        },
      ],
    },
  ]);
  s.roles.set({ ana: [], caio: [] });
  expect(
    (await s.call("GET", "/v1/artifacts?needsMe=true", "caio")).body.artifacts,
  ).toEqual([]);
  await s.ports.store.transaction(async (tx) => {
    await s.ports.artifactEvents.save(tx, {
      position: "102",
      artifact,
      type: "execution-run.resolved",
      executionRun: "run",
      time: "2026-12-14T00:00:02Z",
    });
    await s.ports.artifactEvents.save(tx, {
      position: "102",
      artifact,
      type: "execution-run.resolved",
      executionRun: "run",
      time: "2026-12-14T00:00:02Z",
    });
    return { commit: true, result: null };
  });
  expect(await s.ports.store.collectionRevision()).toBe(before + 2);
  expect(
    (await s.call("GET", "/v1/artifacts?executionStopped=true", "caio")).body
      .artifacts,
  ).toEqual([]);
});

test("needsMe follows the actionable step before and after filling required input", async () => {
  const s = studio();
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const base = `/flow-runs/${started.body.flowRun}/steps/describe`;
  const initial = await s.call("GET", base, "ana");
  expect(initial.body.actions).toContain("save-input");
  expect(
    (await s.call("GET", "/v1/artifacts?needsMe=true", "ana")).body.artifacts,
  ).toHaveLength(1);
  expect(
    (
      await s.call("PUT", `${base}/inputs/idea`, "ana", {
        version: 1,
        value: "Filled",
      })
    ).status,
  ).toBe(204);
  const filled = await s.call("GET", base, "ana");
  expect(filled.body.actions).toContain("request-revision");
  expect(
    (await s.call("GET", "/v1/artifacts?needsMe=true", "ana")).body.artifacts,
  ).toHaveLength(1);
});

test("summary does not disclose another person's open input", async () => {
  const s = studio();
  await s.signIn("ana");
  await s.signIn("bea");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const run = started.body.flowRun as string;
  expect(
    (
      await s.call(
        "PUT",
        `/flow-runs/${run}/steps/describe/inputs/idea`,
        "ana",
        {
          version: 1,
          value: "private-open-input",
        },
      )
    ).status,
  ).toBe(204);
  const list = await s.call("GET", "/v1/artifacts?needsMe=true", "bea");
  expect(list.status).toBe(200);
  expect(JSON.stringify(list.body)).not.toContain("private-open-input");
});

test("the person who requested a revision can retry its failed round", async () => {
  const s = studio();
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const run = started.body.flowRun as string;
  const base = `/flow-runs/${run}/steps/describe`;
  let revision = await s.ports.store.collectionRevision();
  expect(
    (
      await s.call("PUT", `${base}/inputs/idea`, "ana", {
        version: 1,
        value: "idea",
      })
    ).status,
  ).toBe(204);
  expect(await s.ports.store.collectionRevision()).toBe(++revision);
  expect(
    (
      await s.call("POST", `${base}/comments`, "ana", {
        version: 1,
        field: "idea",
        text: "A comment",
      })
    ).status,
  ).toBe(201);
  expect(await s.ports.store.collectionRevision()).toBe(++revision);
  expect(
    (
      await s.call("POST", `${base}/reactions`, "ana", {
        version: 1,
        reaction: "request-revision",
      })
    ).status,
  ).toBe(201);
  expect(await s.ports.store.collectionRevision()).toBe(++revision);
  const item = s.work().at(-1);
  if (item === undefined) throw new Error("missing revision work");
  await s.endItem(item.event.id as string, { kind: "given-up", attempts: 3 });
  expect(await s.ports.store.collectionRevision()).toBe(++revision);
  expect(
    (await s.call("GET", "/v1/artifacts?needsMe=true", "ana")).body.artifacts,
  ).toHaveLength(1);
  expect((await s.call("POST", `${base}/retry`, "ana")).status).toBe(202);
  expect(await s.ports.store.collectionRevision()).toBe(++revision);
  expect(
    (await s.call("GET", "/v1/artifacts?needsMe=true", "ana")).body.artifacts,
  ).toEqual([]);
});

test("list does not invoke the full artifact reader", async () => {
  const s = studio();
  await s.signIn("ana");
  await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const signed = await s.call("POST", "/sessions", null, {
    username: "ana",
    password: "a-long-password",
  });
  const ports = {
    ...s.ports,
    store: {
      ...s.ports.store,
      loadArtifact: async () => {
        throw new Error("full artifact read is forbidden");
      },
    },
  };
  const answer = await handleRequest(ports, {
    method: "GET",
    path: "/v1/artifacts",
    authorization: `Bearer ${signed.body.token}`,
    body: undefined,
  });
  expect("status" in answer && answer.status).toBe(200);
});
