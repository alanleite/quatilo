import { expect, test } from "bun:test";
import { ideaAtShape, shapedFields, studio } from "./harness.ts";

test("a round admits generated files once and keeps excluded files in its version", async () => {
  const s = studio();
  await s.signIn("ana");
  const { artifact, flowRun } = await ideaAtShape(s);
  const id = s.work()[0]?.event.id as string;
  const files = {
    "fields.json": shapedFields(),
    "files/notes.md": "Generated notes",
    "files/duplicate.txt": "Generated notes",
    "files/screen.html": "<p>Hello</p>",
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
      "files/good.md": "Good",
      "files/bad.json": "{",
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
    Array.from({ length: 20 }, (_, i) => [
      `files/file-${i}.txt`,
      `content ${i}`,
    ]),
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

test("system output stays in its versions, out of the library and the approval, across rounds", async () => {
  const s = studio();
  await s.signIn("ana");
  const { artifact, flowRun } = await ideaAtShape(s);
  const attached = await s.call("POST", `/artifacts/${artifact}/files`, "ana", {
    operationId: "brief",
    name: "brief.txt",
    declaredType: "text/plain",
    bytes: new TextEncoder().encode("Person brief"),
  });
  expect(attached.status).toBe(201);
  const shape = `/flow-runs/${flowRun}/steps/shape`;
  for (const round of [1, 2, 3]) {
    const item = s.work().at(-1);
    await s.endItem(item?.event.id as string, {
      kind: "completed",
      files: {
        "fields.json": shapedFields(),
        "spec.md": `# Spec ${round}`,
        "notes/context.json": `{"round":${round}}`,
        "files/analysis.md": "# Market analysis",
      },
    });
    const open = await s.call("GET", shape, "ana");
    expect((open.body.current as { number: number }).number).toBe(round);
    expect(
      (open.body.current as { files: { path: string }[] }).files
        .map((f) => f.path)
        .toSorted(),
    ).toEqual([
      "fields.json",
      "files/analysis.md",
      "notes/context.json",
      "spec.md",
    ]);
    expect(open.body.consideredFiles).toEqual([
      expect.objectContaining({ name: "brief.txt" }),
      expect.objectContaining({ name: "analysis.md" }),
    ]);
    const reaction = await s.call("POST", `${shape}/reactions`, "ana", {
      version: round,
      reaction: round < 3 ? "request-revision" : "approve",
      selectionRevision: open.body.selectionRevision,
    });
    expect(reaction.body).toEqual({
      state: round < 3 ? "writing" : "finished",
    });
  }
  const library = await s.call("GET", `/artifacts/${artifact}/files`, "ana");
  expect(library.body.files).toEqual([
    expect.objectContaining({ name: "brief.txt", considered: true }),
    expect.objectContaining({ name: "analysis.md", considered: true }),
  ]);
  const finished = await s.call("GET", shape, "ana");
  expect(finished.body.step).toMatchObject({ state: "finished" });
  expect(
    (finished.body.consideredFiles as { name: string }[]).map((f) => f.name),
  ).toEqual(["brief.txt", "analysis.md"]);
  expect(
    s.committed().facts.filter((fact) => fact.type === "artifact-file.added"),
  ).toHaveLength(1);
});
