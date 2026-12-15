// Rounds on the fakes: recording a version once, self-healing with three
// attempts in all, and failing (User Story 4; CI-004, CI-006).
import { describe, expect, test } from "bun:test";
import { handleFact } from "../../src/app/handle-fact.ts";
import { attachFile } from "../../src/app/library.ts";
import { ideaAtShape, type Studio, shapedFields, studio } from "./harness.ts";

const missingAudience = JSON.stringify({
  fields: [
    {
      name: "problem",
      component: "textarea",
      props: { label: "Problem" },
      readOnly: true,
      required: true,
      value: "Slow",
    },
  ],
});

async function atShape() {
  const s = studio();
  await s.signIn("ana");
  const { flowRun } = await ideaAtShape(s);
  const shape = `/flow-runs/${flowRun}/steps/shape`;
  return {
    s,
    shape,
    read: async () => (await s.call("GET", shape, "ana")).body,
  };
}

const itemId = (s: Studio, n: number) => s.work()[n]?.event.id as string;
const recorded = (s: Studio) =>
  s.committed().facts.filter((f) => f.type === "version.recorded").length;

async function makeCurrentRoundLegacy(s: Studio, artifactId: string) {
  const workItem = itemId(s, 0);
  await s.ports.store.transaction(async (tx) => {
    const artifact = tx.state.artifacts.get(artifactId);
    if (!artifact) throw new Error("artifact not found");
    tx.state.artifacts.set(artifactId, {
      ...artifact,
      runs: artifact.runs.map((run) => ({
        ...run,
        rounds: run.rounds.map((round) =>
          round.items.some((item) => item.workItem === workItem)
            ? { ...round, generationFiles: null, versionManifests: null }
            : round,
        ),
      })),
    });
    return { commit: true, result: null };
  });
}

describe("recording a round's result", () => {
  test("the same fact read twice records one version", async () => {
    const { s, read } = await atShape();
    await s.endItem(itemId(s, 0), {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    });
    await s.endItem(itemId(s, 0), {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    });
    expect(recorded(s)).toBe(3);
    expect((await read()).history).toEqual([]);
  });

  test("an attempt that failed and goes back to the queue changes nothing", async () => {
    const { s, read } = await atShape();
    await s.endItem(itemId(s, 0), { kind: "waiting" });
    expect((await read()).step).toMatchObject({ state: "writing" });
    expect(s.work()).toHaveLength(1);
  });

  test("a work item Studio did not enqueue is ignored", async () => {
    const { s } = await atShape();
    const before = JSON.stringify(s.committed());
    await s.endItem("00000000-0000-4000-8000-00000000abcd", {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    });
    expect(JSON.stringify(s.committed())).toBe(before);
  });

  test("content missing from the store is a problem that names the path, never the hash", async () => {
    const { s } = await atShape();
    const fact = {
      type: "run.attempt-ended",
      causedBy: itemId(s, 0),
      payload: {
        item: "completed",
        result: {
          attempt: 1,
          outcome: "succeeded",
          output: {
            files: [
              { path: "spec.md", hash: `sha256:${"1".repeat(64)}`, size: 3 },
              {
                path: "fields.json",
                hash: s.content.put(shapedFields()),
                size: new TextEncoder().encode(shapedFields()).byteLength,
              },
            ],
          },
        },
        attempts: [],
      },
    };
    await s.ports.store.transaction(async (tx) => {
      await handleFact(s.ports, fact, tx);
      return { commit: true, result: null };
    });
    const retry = s.work()[1];
    const problems = (
      (retry?.event.payload ?? {}) as { input: { problems: string[] } }
    ).input.problems;
    expect(problems).toEqual(["the content of spec.md is not stored"]);
    expect(JSON.stringify(problems)).not.toContain("sha256:");
  });

  test("a result for a round that is no longer current records nothing", async () => {
    const { s, shape, read } = await atShape();
    await s.endItem(itemId(s, 0), {
      kind: "completed",
      attempt: 1,
      files: { "fields.json": missingAudience },
    });
    await s.endItem(itemId(s, 1), {
      kind: "completed",
      attempt: 2,
      files: { "fields.json": missingAudience },
    });
    expect((await read()).step).toMatchObject({ state: "failed" });
    await s.call("POST", `${shape}/retry`, "ana");
    expect(s.work()).toHaveLength(3);
    await s.endItem(itemId(s, 1), {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    });
    expect((await read()).step).toMatchObject({ state: "writing" });
    expect(recorded(s)).toBe(2);
  });
});

describe("self-healing rounds", () => {
  for (const problem of ["size", "hash"] as const) {
    test(`a fields ${problem} mismatch retries without recording a version or generated file`, async () => {
      const { s, read } = await atShape();
      const artifactId = (await read()).artifact as string;
      const before = s.committed();
      const fields = shapedFields();
      const hash = s.content.put(fields);
      const generated = s.content.put("new reference");
      const ports = {
        ...s.ports,
        content: {
          ...s.ports.content,
          read: async (requested: string) => {
            const result = await s.ports.content.read(requested);
            if (
              problem !== "hash" ||
              requested !== hash ||
              result.kind !== "found"
            )
              return result;
            const bytes = result.bytes.slice();
            bytes[0] = 32;
            return { kind: "found" as const, bytes };
          },
        },
      };
      const fact = {
        type: "run.attempt-ended",
        causedBy: itemId(s, 0),
        payload: {
          item: "completed",
          result: {
            attempt: 1,
            outcome: "succeeded",
            output: {
              files: [
                {
                  path: "fields.json",
                  hash,
                  size:
                    new TextEncoder().encode(fields).byteLength +
                    (problem === "size" ? 1 : 0),
                },
                { path: "generated.txt", hash: generated, size: 13 },
              ],
            },
          },
          attempts: [],
        },
      };
      await s.ports.store.transaction(async (tx) => {
        await handleFact(ports, fact, tx);
        return { commit: true, result: null };
      });
      const after = s.committed();
      expect(
        after.artifacts.get(artifactId)?.runs.map((run) => run.versions),
      ).toEqual(
        before.artifacts.get(artifactId)?.runs.map((run) => run.versions),
      );
      expect(after.artifacts.get(artifactId)?.library).toEqual(
        before.artifacts.get(artifactId)?.library,
      );
      expect(after.libraryActions).toEqual(before.libraryActions);
      expect(
        after.facts.filter((f) => f.type === "artifact-file.added"),
      ).toEqual(before.facts.filter((f) => f.type === "artifact-file.added"));
      const input = (
        (s.work()[1]?.event.payload ?? {}) as { input: { problems: string[] } }
      ).input;
      expect(input.problems).toEqual([
        `fields.json cannot be read: its ${problem} does not match its content`,
      ]);
    });
  }

  test("an in-flight legacy round fails safely instead of retrying with the current selection", async () => {
    const { s, read } = await atShape();
    const artifactId = (await read()).artifact as string;
    await makeCurrentRoundLegacy(s, artifactId);
    const attached = await attachFile(s.ports, {
      artifact: artifactId,
      person: "ana",
      operationId: "current-selection",
      name: "current.txt",
      declaredType: "text/plain",
      bytes: new TextEncoder().encode("current selection"),
    });
    if ("kind" in attached) throw new Error("attachment refused");
    const before = recorded(s);
    await s.endItem(itemId(s, 0), {
      kind: "completed",
      files: { "fields.json": "not json" },
    });
    expect(s.work()).toHaveLength(1);
    expect(recorded(s)).toBe(before);
    expect((await read()).round).toMatchObject({
      state: "failed",
      attempts: 1,
      problems: expect.arrayContaining([
        "the original round selection or version manifests are unknown",
      ]),
    });
    const failure = s
      .committed()
      .facts.findLast((f) => f.type === "round.failed");
    expect(failure?.payload).toMatchObject({
      problems: expect.arrayContaining([
        "the original round selection or version manifests are unknown",
      ]),
    });
    expect(JSON.stringify(failure)).not.toContain("sha256:");
  });

  test("a valid legacy result with a generated file records neither version nor admission", async () => {
    const { s, read } = await atShape();
    const artifactId = (await read()).artifact as string;
    await makeCurrentRoundLegacy(s, artifactId);
    const before = s.committed();
    await s.endItem(itemId(s, 0), {
      kind: "completed",
      files: {
        "fields.json": shapedFields(),
        "generated.txt": "new reference",
      },
    });
    const after = s.committed();
    expect(
      after.artifacts.get(artifactId)?.runs.map((run) => run.versions),
    ).toEqual(
      before.artifacts.get(artifactId)?.runs.map((run) => run.versions),
    );
    expect(recorded(s)).toBe(
      before.facts.filter((f) => f.type === "version.recorded").length,
    );
    expect(after.artifacts.get(artifactId)?.library).toEqual(
      before.artifacts.get(artifactId)?.library,
    );
    expect(after.libraryActions).toEqual(before.libraryActions);
    expect(after.facts.filter((f) => f.type === "artifact-file.added")).toEqual(
      before.facts.filter((f) => f.type === "artifact-file.added"),
    );
    expect(s.work()).toHaveLength(1);
    expect((await read()).round).toMatchObject({
      state: "failed",
      problems: expect.arrayContaining([
        "the original round selection or version manifests are unknown",
      ]),
    });
    expect(
      after.facts.findLast((f) => f.type === "round.failed")?.payload,
    ).toMatchObject({
      problems: expect.arrayContaining([
        "the original round selection or version manifests are unknown",
      ]),
    });
  });

  test("an invalid result enqueues the same round again with the attempts left and what was wrong", async () => {
    const { s, read } = await atShape();
    await s.endItem(itemId(s, 0), {
      kind: "completed",
      attempt: 1,
      files: { "fields.json": missingAudience },
    });
    expect(s.work().map((w) => w.attemptLimit)).toEqual([3, 2]);
    const input = (
      (s.work()[1]?.event.payload ?? {}) as {
        input: { problems: string[]; kind: string };
      }
    ).input;
    expect(input.kind).toBe("start");
    expect(input.problems).toEqual([
      "fields.json: the declared field audience is missing",
    ]);
    expect((await read()).step).toMatchObject({ state: "writing" });
    expect(s.committed().facts.map((f) => f.type)).not.toContain(
      "round.failed",
    );
  });

  test("three invalid results fail the round with no fourth attempt", async () => {
    const { s, read } = await atShape();
    for (let n = 0; n < 3; n++)
      await s.endItem(itemId(s, n), {
        kind: "completed",
        attempt: 1,
        files: { "fields.json": "not json" },
      });
    expect(s.work().map((w) => w.attemptLimit)).toEqual([3, 2, 1]);
    const failed = await read();
    expect(failed.step).toMatchObject({ state: "failed" });
    expect(failed.round).toMatchObject({
      state: "failed",
      attempts: 3,
      problems: ["fields.json cannot be read: it is not JSON"],
    });
    expect(failed.actions).toEqual(["retry"]);
    expect(
      s.committed().facts.filter((f) => f.type === "round.failed"),
    ).toHaveLength(1);
  });

  test("two attempts spent on one item, then an invalid result, fail the round", async () => {
    const { s, read } = await atShape();
    await s.endItem(itemId(s, 0), {
      kind: "completed",
      attempt: 2,
      files: { "fields.json": missingAudience },
    });
    expect(s.work().map((w) => w.attemptLimit)).toEqual([3, 1]);
    await s.endItem(itemId(s, 1), {
      kind: "completed",
      attempt: 1,
      files: { "fields.json": missingAudience },
    });
    expect((await read()).round).toMatchObject({
      state: "failed",
      attempts: 3,
    });
  });

  test("a given-up item fails the round; asking again starts three new attempts", async () => {
    const { s, shape, read } = await atShape();
    await s.endItem(itemId(s, 0), { kind: "given-up", attempts: 3 });
    expect((await read()).round).toMatchObject({
      state: "failed",
      attempts: 3,
    });
    expect((await s.call("POST", `${shape}/retry`, "ana")).body).toEqual({
      state: "writing",
    });
    expect(s.work().map((w) => w.attemptLimit)).toEqual([3, 3]);
    await s.endItem(itemId(s, 1), {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    });
    expect((await read()).step).toMatchObject({ state: "open" });
  });

  test("a catalog that cannot be read fails the round at once, spending no attempt", async () => {
    const s = studio();
    await s.signIn("ana");
    const { flowRun } = await ideaAtShape(s, "ana", () => {
      s.workspace.files.options = { unreadable: "no such file" };
    });
    const step = (
      await s.call("GET", `/flow-runs/${flowRun}/steps/shape`, "ana")
    ).body;
    expect(step.step).toMatchObject({ state: "failed" });
    expect(step.round).toMatchObject({ attempts: 0 });
    expect(s.work()).toEqual([]);
  });
});

describe("who holds a writing round (spec 012, User Story 4)", () => {
  type RoundView = {
    startedAt: string;
    attempt: number;
    attemptLimit: number;
    runner: string | null;
  };
  const roundOf = async (read: () => Promise<Record<string, unknown>>) =>
    (await read()).round as RoundView;

  test("a round no Runner took yet is on attempt 1 with no Runner, since its start", async () => {
    const { s, read } = await atShape();
    const round = await roundOf(read);
    expect(round).toMatchObject({ attempt: 1, attemptLimit: 3, runner: null });
    expect(round.startedAt).toBe(s.clock.clock.now());
  });

  test("a Runner's run.validated names it, and a later attempt counts", async () => {
    const { s, read } = await atShape();
    await s.startAttempt(itemId(s, 0), 1, "runner-b");
    expect(await roundOf(read)).toMatchObject({
      attempt: 1,
      runner: "runner-b",
    });
    await s.startAttempt(itemId(s, 0), 2, "runner-a");
    expect(await roundOf(read)).toMatchObject({
      attempt: 2,
      runner: "runner-a",
    });
  });

  test("an older attempt, or a work item that is not a round's, changes nothing", async () => {
    const { s, read } = await atShape();
    await s.startAttempt(itemId(s, 0), 2, "runner-a");
    const before = JSON.stringify(s.committed());
    await s.startAttempt(itemId(s, 0), 1, "runner-b");
    await s.startAttempt("00000000-0000-4000-8000-00000000abcd", 1, "runner-b");
    expect(JSON.stringify(s.committed())).toBe(before);
    expect(await roundOf(read)).toMatchObject({
      attempt: 2,
      runner: "runner-a",
    });
  });

  test("after an invalid result the next work item counts after the spent attempts, with no Runner until one takes it", async () => {
    const { s, read } = await atShape();
    await s.startAttempt(itemId(s, 0), 1, "runner-b");
    await s.endItem(itemId(s, 0), {
      kind: "completed",
      files: { "fields.json": missingAudience },
    });
    expect(await roundOf(read)).toMatchObject({ attempt: 2, runner: null });
    await s.startAttempt(itemId(s, 0), 2, "runner-a");
    expect(await roundOf(read)).toMatchObject({ attempt: 2, runner: null });
    await s.startAttempt(itemId(s, 1), 1, "runner-a");
    expect(await roundOf(read)).toMatchObject({
      attempt: 2,
      runner: "runner-a",
    });
  });
});
