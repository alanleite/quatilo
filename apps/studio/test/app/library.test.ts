import { expect, test } from "bun:test";
import { attachFile, setFileConsidered } from "../../src/app/library.ts";
import { studio } from "./harness.ts";

test("attaching, replaying and reconsidering preserves identity and history", async () => {
  const s = studio();
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "review" });
  const artifact = started.body.artifact as string;
  const input = {
    artifact,
    person: "ana",
    operationId: "one",
    name: "reference.txt",
    declaredType: "text/plain",
    bytes: new TextEncoder().encode("reference"),
  };
  const firstAnswer = await s.call(
    "POST",
    `/artifacts/${artifact}/files`,
    "ana",
    {
      operationId: input.operationId,
      name: input.name,
      declaredType: input.declaredType,
      bytes: input.bytes,
    },
  );
  expect(firstAnswer.status).toBe(201);
  const first = firstAnswer.body as {
    id: string;
    considered: boolean;
    selectionRevision: number;
  };
  expect(first).toMatchObject({ considered: true, selectionRevision: 1 });
  expect(await attachFile(s.ports, input)).toEqual(first);
  expect(
    await attachFile(s.ports, { ...input, name: "different.txt" }),
  ).toMatchObject({ kind: "refusal", code: "operation-conflict" });
  if ("kind" in first) throw new Error("attach refused");
  const listed = await s.call("GET", `/artifacts/${artifact}/files`, "ana");
  expect(listed.status).toBe(200);
  expect(
    (await s.call("GET", `/artifacts/${artifact}/files`, null)).status,
  ).toBe(401);
  expect(JSON.stringify(listed.body)).not.toContain("sha256:");
  expect(listed.body.files).toMatchObject([
    { id: first.id, name: "reference.txt" },
  ]);
  expect(
    (
      await s.call(
        "PUT",
        `/artifacts/${artifact}/files/${first.id}/consideration`,
        "ana",
        {
          operationId: "route-change",
          considered: false,
        },
      )
    ).body,
  ).toMatchObject({ id: first.id, considered: false, selectionRevision: 2 });
  expect(
    (
      await s.call(
        "PUT",
        `/artifacts/${artifact}/files/${first.id}/consideration`,
        "ana",
        {
          operationId: "route-change",
          considered: false,
        },
      )
    ).body,
  ).toMatchObject({ id: first.id, considered: false, selectionRevision: 2 });
  const download = await s.call(
    "GET",
    `/artifacts/${artifact}/files/${first.id}`,
    "ana",
  );
  expect(download.body.file).toBe("reference");
  expect(
    (
      await s.call(
        "GET",
        `/artifacts/${crypto.randomUUID()}/files/${first.id}`,
        "ana",
      )
    ).status,
  ).toBe(404);
  expect(
    await setFileConsidered(s.ports, {
      artifact,
      person: "ana",
      operationId: "two",
      file: first.id,
      considered: true,
    }),
  ).toMatchObject({ considered: true, selectionRevision: 3 });
  expect(
    await attachFile(s.ports, {
      ...input,
      operationId: "three",
      name: "other.txt",
    }),
  ).toEqual({ id: first.id, considered: true, selectionRevision: 3 });
  expect(s.committed().libraryActions.map((action) => action.action)).toEqual([
    "attached",
    "disregarded",
    "considered",
    "attached",
  ]);
  const fileFacts = s
    .committed()
    .facts.filter((fact) => fact.type === "artifact.file-changed");
  expect(fileFacts).toHaveLength(4);
  expect(JSON.stringify(fileFacts)).not.toContain("sha256:");
});

test("library history exposes generated origin while preserving human entries", async () => {
  const s = studio();
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "review" });
  const artifact = started.body.artifact as string;
  const human = {
    artifact,
    file: "00000000-0000-4000-8000-0000000000f1",
    person: "ana",
    action: "attached" as const,
    at: "2026-12-14T12:00:00Z",
    flowRun: null,
    stepIndex: null,
    version: null,
  };
  const generated = {
    artifact,
    file: "00000000-0000-4000-8000-0000000000f2",
    person: null,
    action: "added" as const,
    round: "round-1",
    at: "2026-12-14T12:01:00Z",
    flowRun: "run-1",
    stepIndex: 0,
    version: 1,
  };
  await s.ports.store.transaction(async (tx) => {
    await s.ports.store.addLibraryAction(tx, human);
    await s.ports.store.addLibraryAction(tx, generated);
    return { commit: true, result: null };
  });
  const response = await s.call("GET", `/artifacts/${artifact}/files`, "ana");
  expect(response.status).toBe(200);
  expect(response.body.history).toEqual([{ ...human, round: null }, generated]);
});

test("deterministic invalid uploads replay without storing content or history", async () => {
  const s = studio();
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "review" });
  const input = {
    artifact: started.body.artifact as string,
    person: "ana",
    operationId: "bad",
    name: "bad.json",
    declaredType: "application/json",
    bytes: new TextEncoder().encode("{"),
  };
  const first = await attachFile(s.ports, input);
  expect(first).toMatchObject({ kind: "refusal", code: "unsupported-file" });
  expect(await attachFile(s.ports, input)).toEqual(first);
  expect(s.committed().contents.size).toBe(0);
  expect(s.committed().libraryActions).toHaveLength(0);
  expect(s.committed().libraryOperations).toHaveLength(1);
});

test("an archived-artifact refusal replays even after unarchiving", async () => {
  const s = studio();
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "review" });
  const artifact = started.body.artifact as string;
  const archive = async (archivedAt: string | null) =>
    s.ports.store.transaction(async (tx) => {
      await s.ports.store.apply(tx, artifact, [
        {
          kind: "set-artifact-archived",
          artifact,
          archivedAt,
          by: archivedAt === null ? null : "ana",
        },
      ]);
      return { commit: true, result: null };
    });
  const input = {
    artifact,
    person: "ana",
    operationId: "archived",
    name: "reference.txt",
    declaredType: "text/plain",
    bytes: new TextEncoder().encode("reference"),
  };
  await archive("2026-12-14T00:00:00Z");
  const rejected = await attachFile(s.ports, input);
  expect(rejected).toMatchObject({
    kind: "refusal",
    code: "artifact-archived",
  });
  await archive(null);
  expect(await attachFile(s.ports, input)).toEqual(rejected);
});

test("a failed history event rolls back file, bytes and operation receipt", async () => {
  const s = studio();
  await s.signIn("ana");
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "review" });
  const artifact = started.body.artifact as string;
  const ports = {
    ...s.ports,
    facts: {
      ...s.ports.facts,
      write: async () => {
        throw new Error("storage failed");
      },
    },
  };
  await expect(
    attachFile(ports, {
      artifact,
      person: "ana",
      operationId: "failed",
      name: "reference.txt",
      declaredType: "text/plain",
      bytes: new TextEncoder().encode("reference"),
    }),
  ).rejects.toThrow("storage failed");
  const state = s.committed();
  expect(state.artifacts.get(artifact)?.library.files).toEqual([]);
  expect(state.contents.size).toBe(0);
  expect(state.libraryActions).toEqual([]);
  expect(state.libraryOperations).toEqual([]);
});
