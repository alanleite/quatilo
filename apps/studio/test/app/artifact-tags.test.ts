// Artifact tags and flow history in the list, through the API
// (specs/109-artifact-tags): only the flows change tags, every change is a
// fact and an activity event, and the list returns and filters both.
import { expect, test } from "bun:test";
import { projectFact } from "../../src/app/project-fact.ts";
import { reviewYaml } from "../../src/testing/fixtures.ts";
import { studio } from "./harness.ts";

const step = (id: string, tags?: unknown) => ({
  ...reviewYaml.steps[0],
  id,
  skills: undefined,
  rule: { minPeople: 1 },
  ...(tags === undefined ? {} : { tags }),
});

const planYaml = {
  version: 1,
  id: "plan",
  name: "Plan",
  tags: ["long-term-plan", "draft"],
  steps: [step("spec", { apply: ["approved"], remove: ["draft"] })],
};

const shipYaml = {
  version: 1,
  id: "ship",
  name: "Ship",
  requires: ["plan"],
  tags: ["hotfix"],
  steps: [
    step("build", { remove: ["long-term-plan"] }),
    step("check", { apply: ["hotfix"] }),
  ],
};

const plainYaml = {
  version: 1,
  id: "plain",
  name: "Plain",
  steps: [step("only")],
};

function tagged() {
  const s = studio();
  s.workspace.files.flows = [
    { file: "plan.yaml", content: { parsed: planYaml } },
    { file: "ship.yaml", content: { parsed: shipYaml } },
    { file: "plain.yaml", content: { parsed: plainYaml } },
  ];
  return s;
}

const approve = (
  s: ReturnType<typeof studio>,
  flowRun: string,
  stepId: string,
) =>
  s.call("POST", `/flow-runs/${flowRun}/steps/${stepId}/reactions`, "ana", {
    version: 1,
    reaction: "approve",
  });

test("a flow's tags apply when its run starts, and a step's when it finishes", async () => {
  const s = tagged();
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "plan" });
  expect(started.status).toBe(201);
  const artifact = started.body.artifact as string;
  const tags = async () =>
    (await s.call("GET", `/artifacts/${artifact}`, "ana")).body.tags;
  expect(await tags()).toEqual(["draft", "long-term-plan"]);
  expect(
    (await approve(s, started.body.flowRun as string, "spec")).body,
  ).toEqual({ state: "finished" });
  expect(await tags()).toEqual(["approved", "long-term-plan"]);
  const ship = await s.call("POST", "/flow-runs", "ana", {
    flow: "ship",
    artifact,
  });
  expect(ship.status).toBe(201);
  expect(await tags()).toEqual(["approved", "hotfix", "long-term-plan"]);
  await approve(s, ship.body.flowRun as string, "build");
  expect(await tags()).toEqual(["approved", "hotfix"]);
  await approve(s, ship.body.flowRun as string, "check");
  expect(await tags()).toEqual(["approved", "hotfix"]);

  const facts = s
    .committed()
    .facts.filter((fact) => fact.type === "artifact.tags-changed");
  expect(
    facts.map((fact) => ({
      actor: fact.actor,
      artifact: fact.artifact,
      flowRun: fact.flowRun,
      payload: fact.payload,
    })),
  ).toEqual([
    {
      actor: { kind: "component", id: "studio" },
      artifact,
      flowRun: started.body.flowRun,
      payload: {
        flow: "plan",
        added: ["draft", "long-term-plan"],
        removed: [],
        tags: ["draft", "long-term-plan"],
      },
    },
    {
      actor: { kind: "component", id: "studio" },
      artifact,
      flowRun: started.body.flowRun,
      payload: {
        flow: "plan",
        step: "spec",
        added: ["approved"],
        removed: ["draft"],
        tags: ["approved", "long-term-plan"],
      },
    },
    {
      actor: { kind: "component", id: "studio" },
      artifact,
      flowRun: ship.body.flowRun,
      payload: {
        flow: "ship",
        added: ["hotfix"],
        removed: [],
        tags: ["approved", "hotfix", "long-term-plan"],
      },
    },
    {
      actor: { kind: "component", id: "studio" },
      artifact,
      flowRun: ship.body.flowRun,
      payload: {
        flow: "ship",
        step: "build",
        added: [],
        removed: ["long-term-plan"],
        tags: ["approved", "hotfix"],
      },
    },
  ]);
  const types = s
    .committed()
    .facts.filter((fact) => fact.artifact === artifact)
    .map((fact) => fact.type);
  expect(types.slice(0, 3)).toEqual([
    "flow-run.started",
    "artifact.tags-changed",
    "version.recorded",
  ]);
  const finished = types.indexOf("step.finished");
  expect(types.slice(finished, finished + 3)).toEqual([
    "step.finished",
    "artifact.tags-changed",
    "flow-run.finished",
  ]);

  await s.ports.store.transaction(async (tx) => {
    for (const [index, fact] of s.committed().facts.entries())
      await projectFact(
        s.ports.artifactEvents,
        { ...fact, order: index + 1 },
        tx,
        s.ports.store,
      );
    return { commit: true, result: null };
  });
  const events = (await s.call("GET", `/artifacts/${artifact}/events`, "ana"))
    .body.events as Record<string, unknown>[];
  const changed = events.filter((e) => e.type === "artifact.tags-changed");
  expect(changed).toHaveLength(4);
  expect(changed[1]).toMatchObject({
    flowRun: started.body.flowRun,
    flow: "plan",
    step: "spec",
    added: ["approved"],
    removed: ["draft"],
    tags: ["approved", "long-term-plan"],
  });
  expect(changed[1]?.person).toBeUndefined();
});

test("a flow without tags, or one that changes nothing, records no tag fact", async () => {
  const s = tagged();
  await s.signIn("ana");
  const plain = await s.call("POST", "/flow-runs", "ana", { flow: "plain" });
  await approve(s, plain.body.flowRun as string, "only");
  expect(
    (await s.call("GET", `/artifacts/${plain.body.artifact}`, "ana")).body.tags,
  ).toEqual([]);
  expect(
    s.committed().facts.filter((fact) => fact.type === "artifact.tags-changed"),
  ).toEqual([]);
});

test("the list returns tags, the active flow run and the finished ones, and filters by tag and finished flow", async () => {
  const s = tagged();
  await s.signIn("ana");
  const plan = await s.call("POST", "/flow-runs", "ana", { flow: "plan" });
  const artifact = plan.body.artifact as string;
  await approve(s, plan.body.flowRun as string, "spec");
  const ship = await s.call("POST", "/flow-runs", "ana", {
    flow: "ship",
    artifact,
  });
  const other = await s.call("POST", "/flow-runs", "ana", { flow: "plain" });
  const list = async (query = "") => {
    const answer = await s.call("GET", `/v1/artifacts${query}`, "ana");
    expect(answer.status).toBe(200);
    return answer.body.artifacts as Record<string, unknown>[];
  };
  const all = await list();
  const summary = all.find((a) => a.id === artifact);
  expect(summary).toMatchObject({
    tags: ["approved", "hotfix", "long-term-plan"],
    flowRun: {
      id: ship.body.flowRun,
      flow: { id: "ship", name: "Ship", version: 1 },
      state: "running",
      step: { id: "build", state: "open" },
    },
    finishedFlowRuns: [
      {
        id: plan.body.flowRun,
        flow: { id: "plan", name: "Plan", version: 1 },
      },
    ],
  });
  const finishedRuns = (summary?.finishedFlowRuns ?? []) as {
    finishedAt: string;
  }[];
  expect(finishedRuns[0]?.finishedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
  expect(all.find((a) => a.id === other.body.artifact)).toMatchObject({
    tags: [],
    finishedFlowRuns: [],
    flowRun: { state: "running", flow: { id: "plain" } },
  });
  const ids = async (query: string) => (await list(query)).map((a) => a.id);
  expect(await ids("?tag=hotfix")).toEqual([artifact]);
  expect(await ids("?tag=draft")).toEqual([]);
  expect(await ids("?finishedFlow=plan")).toEqual([artifact]);
  expect(await ids("?flow=plan")).toEqual([]);
  expect(await ids("?flow=ship&finishedFlow=plan&tag=hotfix")).toEqual([
    artifact,
  ]);
  expect(await ids("?finishedFlow=ship")).toEqual([]);
  for (const bad of [
    "?tag=Hotfix",
    "?tag=long%20term",
    "?tag=-x",
    `?tag=${"a".repeat(33)}`,
    "?tag=a&tag=b",
    "?finishedFlow=Plan!",
  ])
    expect((await s.call("GET", `/v1/artifacts${bad}`, "ana")).status).toBe(
      400,
    );
  const first = await s.call("GET", "/v1/artifacts?tag=hotfix&limit=1", "ana");
  const cursor = first.body.nextCursor;
  if (typeof cursor === "string")
    expect(
      (
        await s.call(
          "GET",
          `/v1/artifacts?tag=approved&limit=1&cursor=${encodeURIComponent(cursor)}`,
          "ana",
        )
      ).status,
    ).toBe(400);
});

test("a flow with tags that are not in their normal form is refused whole", async () => {
  const s = tagged();
  await s.signIn("ana");
  s.workspace.files.flows = [
    {
      file: "plan.yaml",
      content: { parsed: { ...planYaml, tags: ["Hotfix"] } },
    },
  ];
  const flows = await s.call("GET", "/flows", "ana");
  expect(flows.body.flows).toEqual([]);
  expect(JSON.stringify(flows.body.refused)).toContain("tags.0");
});
