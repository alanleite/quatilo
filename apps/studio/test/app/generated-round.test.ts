import { expect, test } from "bun:test";
import { ideaAtShape, shapedFields, studio } from "./harness.ts";

test("a round admits generated files once and keeps excluded files in its version", async () => {
  const s = studio();
  await s.signIn("ana");
  const { artifact, flowRun } = await ideaAtShape(s);
  const id = s.work()[0]?.event.id as string;
  const files = {
    "fields.json": shapedFields(),
    "notes.md": "Generated notes",
    "duplicate.txt": "Generated notes",
    "screen.html": "<p>Hello</p>",
  };
  await s.endItem(id, { kind: "completed", files });
  await s.endItem(id, { kind: "completed", files });
  const library = await s.call("GET", `/artifacts/${artifact}/files`, "ana");
  expect(library.status).toBe(200);
  expect(library.body.files).toEqual([
    expect.objectContaining({ name: "notes.md", considered: true }),
  ]);
  const step = await s.call("GET", `/flow-runs/${flowRun}/steps/shape`, "ana");
  expect(JSON.stringify(step.body)).toContain("screen.html");
  expect(JSON.stringify(library.body)).not.toContain("sha256:");
});

test("invalid generated JSON rejects the complete result and retries", async () => {
  const s = studio();
  await s.signIn("ana");
  const { artifact } = await ideaAtShape(s);
  await s.endItem(s.work()[0]?.event.id as string, {
    kind: "completed",
    files: {
      "fields.json": shapedFields(),
      "good.md": "Good",
      "bad.json": "{",
    },
  });
  const library = await s.call("GET", `/artifacts/${artifact}/files`, "ana");
  expect(library.body.files).toEqual([]);
  expect(s.work()).toHaveLength(2);
  expect(JSON.stringify(s.work()[1]?.event)).toContain("invalid JSON");
});

test("a complete batch of twenty files records every admission and fact", async () => {
  const s = studio();
  await s.signIn("ana");
  const { artifact, flowRun } = await ideaAtShape(s);
  const generated = Object.fromEntries(
    Array.from({ length: 20 }, (_, i) => [`file-${i}.txt`, `content ${i}`]),
  );
  await s.endItem(s.work()[0]?.event.id as string, {
    kind: "completed",
    files: { "fields.json": shapedFields(), ...generated },
  });
  const library = await s.call("GET", `/artifacts/${artifact}/files`, "ana");
  expect(library.body.files).toHaveLength(20);
  expect(
    s.committed().facts.filter((fact) => fact.type === "artifact-file.added"),
  ).toHaveLength(20);
  const step = await s.call("GET", `/flow-runs/${flowRun}/steps/shape`, "ana");
  expect(step.body.step).toMatchObject({ state: "open" });
});
