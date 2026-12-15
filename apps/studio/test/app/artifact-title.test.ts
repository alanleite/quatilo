import { expect, test } from "bun:test";
import { rename } from "../../src/app/operations.ts";
import { projectFact } from "../../src/app/project-fact.ts";
import { ideaYaml, reviewYaml } from "../../src/testing/fixtures.ts";
import { ideaAtShape, shapedFields, studio } from "./harness.ts";

test("a version writes its designated artifact title into list and detail", async () => {
  const s = studio();
  s.workspace.files.flows = [
    {
      file: "idea.yaml",
      content: {
        parsed: { ...ideaYaml, title: { step: "shape", field: "problem" } },
      },
    },
    { file: "review.yaml", content: { parsed: reviewYaml } },
  ];
  await s.signIn("ana");
  const { artifact, flowRun } = await ideaAtShape(s);
  expect(
    (await s.call("GET", `/artifacts/${artifact}`, "ana")).body.title,
  ).toBeNull();
  const item = s.work()[0]?.event.id as string;
  await s.endItem(item, {
    kind: "completed",
    files: { "fields.json": shapedFields() },
  });
  expect(
    (await s.call("GET", `/artifacts/${artifact}`, "ana")).body.title,
  ).toBe("Checkout is slow");
  expect(
    (await s.call("GET", "/artifacts", "ana")).body.artifacts,
  ).toMatchObject([{ id: artifact, title: "Checkout is slow" }]);
  const step = `/flow-runs/${flowRun}/steps/shape`;
  expect(
    (
      await s.call("POST", `${step}/reactions`, "ana", {
        version: 1,
        reaction: "request-revision",
      })
    ).status,
  ).toBe(201);
  const revision = s.work().at(-1)?.event.id as string;
  await s.endItem(revision, {
    kind: "completed",
    files: {
      "fields.json": shapedFields().replace(
        "Checkout is slow",
        "Checkout is blocked",
      ),
    },
  });
  expect(
    (await s.call("GET", `/artifacts/${artifact}`, "ana")).body.title,
  ).toBe("Checkout is blocked");
  expect(
    (
      await s.call("PUT", `/artifacts/${artifact}/title`, "ana", {
        title: "Checkout is blocked",
      })
    ).status,
  ).toBe(204);
  expect(
    s
      .committed()
      .facts.filter((fact) => fact.type === "artifact.title-changed"),
  ).toHaveLength(1);
});

test("a person's authenticated rename wins over the arriving AI version", async () => {
  const s = studio();
  s.workspace.files.flows = [
    {
      file: "idea.yaml",
      content: {
        parsed: { ...ideaYaml, title: { step: "shape", field: "problem" } },
      },
    },
    { file: "review.yaml", content: { parsed: reviewYaml } },
  ];
  await s.signIn("ana");
  const { artifact } = await ideaAtShape(s);
  const path = `/artifacts/${artifact}/title`;
  expect((await s.call("PUT", path, null, { title: "Mine" })).status).toBe(401);
  expect((await s.call("PUT", path, "ana", { title: "  " })).status).toBe(400);
  expect((await s.call("PUT", path, "ana", { title: "Mine" })).status).toBe(
    204,
  );
  const titleFact = s
    .committed()
    .facts.find((fact) => fact.type === "artifact.title-changed");
  expect(titleFact).toMatchObject({
    artifact,
    actor: { kind: "person", id: "ana" },
    payload: { title: "Mine" },
  });
  await s.ports.store.transaction(async (tx) => {
    await projectFact(
      s.ports.artifactEvents,
      { ...titleFact, order: 1 },
      tx,
      s.ports.store,
    );
    return { commit: true, result: null };
  });
  expect(
    (await s.call("GET", `/artifacts/${artifact}/events`, "ana")).body.events,
  ).toMatchObject([
    { type: "artifact.title-changed", title: "Mine", person: "ana", artifact },
  ]);
  const item = s.work()[0]?.event.id as string;
  await s.endItem(item, {
    kind: "completed",
    files: { "fields.json": shapedFields() },
  });
  expect(
    (await s.call("GET", `/artifacts/${artifact}`, "ana")).body.title,
  ).toBe("Mine");
  expect((await s.call("PUT", path, "ana", { title: "Mine" })).status).toBe(
    204,
  );
  expect(
    s
      .committed()
      .facts.filter((fact) => fact.type === "artifact.title-changed"),
  ).toHaveLength(1);
});

test("a failed fact write rolls back the title", async () => {
  const s = studio();
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
  const id = started.body.artifact as string;
  const broken = {
    ...s.ports,
    facts: {
      ...s.ports.facts,
      write: async () => {
        throw new Error("fact failed");
      },
    },
  };
  await expect(rename(broken, id, "Mine", "ana")).rejects.toThrow(
    "fact failed",
  );
  expect(
    (await s.call("GET", `/artifacts/${id}`, "ana")).body.title,
  ).toBeNull();
});

test("a concurrent human edit and version leave the human title", async () => {
  const s = studio();
  s.workspace.files.flows = [
    {
      file: "idea.yaml",
      content: {
        parsed: { ...ideaYaml, title: { step: "shape", field: "problem" } },
      },
    },
    { file: "review.yaml", content: { parsed: reviewYaml } },
  ];
  await s.signIn("ana");
  const { artifact } = await ideaAtShape(s);
  const item = s.work()[0]?.event.id as string;
  await Promise.all([
    s.call("PUT", `/artifacts/${artifact}/title`, "ana", { title: "Mine" }),
    s.endItem(item, {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    }),
  ]);
  expect(
    (await s.call("GET", `/artifacts/${artifact}`, "ana")).body.title,
  ).toBe("Mine");
});
