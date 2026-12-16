// The idea flow end to end on the fakes, through the API, with the test
// playing the Runner (User Story 1, T025).
import { describe, expect, test } from "bun:test";
import { ideaAtShape, question, shapedFields, studio } from "./harness.ts";

describe("the idea flow on the fakes", () => {
  test("form, round, revision, approval: the flow run finishes, with its facts in order", async () => {
    const s = studio();
    await s.signIn("ana");
    const { flowRun, artifact } = await ideaAtShape(s);
    const shape = `/flow-runs/${flowRun}/steps/shape`;

    const writing = await s.call("GET", shape, "ana");
    expect(writing.body.step).toEqual({
      id: "shape",
      name: expect.any(String),
      state: "writing",
      fields: ["problem", "audience"],
      skills: { start: "shape-idea", revision: "reshape-idea" },
    });
    expect(writing.body.current).toBeNull();
    expect(writing.body.actions).toEqual([]);

    const [first] = s.work();
    expect(first?.attemptLimit).toBe(3);
    const payload = first?.event.payload as {
      session: { skill: string; model: string };
      versions: unknown[];
      input: {
        kind: string;
        finishedSteps: { approvals: unknown[]; fields: unknown[] }[];
      };
    };
    expect(payload.session.skill).toBe("shape-idea");
    expect(payload.session.model).toBe("openrouter/anthropic/claude-haiku-5.5");
    expect(payload.versions).toHaveLength(1);
    expect(payload.input.kind).toBe("start");
    expect(payload.input.finishedSteps[0]?.approvals).toEqual([
      {
        person: "ana",
        roles: ["product"],
        counts: true,
        snapshot: {},
      },
    ]);
    expect(payload.input.finishedSteps[0]?.fields).toMatchObject([
      { name: "idea", value: "Faster checkout", readOnly: true },
    ]);

    await s.endItem(first?.event.id as string, {
      kind: "completed",
      files: {
        "fields.json": shapedFields([question]),
        "files/idea.md": "# Idea",
      },
    });
    const open = await s.call("GET", shape, "ana");
    expect(open.body.step).toMatchObject({ state: "open" });
    const current = open.body.current as {
      number: number;
      fields: { name: string; value?: string; input?: unknown }[];
      files: { path: string }[];
    };
    expect(current.number).toBe(1);
    expect(current.fields.map((f) => f.name)).toEqual([
      "problem",
      "audience",
      "which-page",
    ]);
    expect(current.fields[2]?.input).toBeNull();
    expect(current.files.map((f) => f.path).toSorted()).toEqual([
      "fields.json",
      "files/idea.md",
    ]);
    expect(open.body.actions).toEqual(["save-input", "comment"]);

    expect(
      (
        await s.call("POST", `${shape}/reactions`, "ana", {
          version: 1,
          reaction: "request-revision",
          selectionRevision: open.body.selectionRevision,
        })
      ).body.error?.code,
    ).toBe("required-input");
    await s.call("PUT", `${shape}/inputs/which-page`, "ana", {
      version: 1,
      value: "Payment",
    });
    expect((await s.call("GET", shape, "ana")).body.actions).toEqual([
      "save-input",
      "comment",
      "request-revision",
    ]);
    const revised = await s.call("POST", `${shape}/reactions`, "ana", {
      version: 1,
      reaction: "request-revision",
      selectionRevision: open.body.selectionRevision,
    });
    expect(revised.body).toEqual({ state: "writing" });

    const second = s.work()[1];
    const input = second?.event.payload as {
      versions: { name: string }[];
      input: {
        kind: string;
        history: { inputs: unknown[] }[];
        fields: { name: string; declared: boolean }[];
      };
    };
    expect(input.input.kind).toBe("revision");
    expect(input.versions.map((v) => v.name)).toEqual([
      "library",
      "r1-describe-2",
      "r1-shape-1",
    ]);
    expect(input.input.history[0]?.inputs).toEqual([
      { person: "ana", field: "which-page", value: "Payment" },
    ]);
    expect(input.input.fields.map((f) => [f.name, f.declared])).toEqual([
      ["problem", true],
      ["audience", true],
      ["which-page", false],
    ]);

    await s.endItem(second?.event.id as string, {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    });
    const two = await s.call("GET", shape, "ana");
    expect((two.body.current as { number: number }).number).toBe(2);
    expect((two.body.history as unknown[]).length).toBe(1);
    const approved = await s.call("POST", `${shape}/reactions`, "ana", {
      version: 2,
      reaction: "approve",
      selectionRevision: two.body.selectionRevision,
    });
    expect(approved.body).toEqual({ state: "finished" });

    const facts = s.committed().facts.map((f) => f.type);
    expect(facts).toEqual([
      "flow-run.started",
      "version.recorded",
      "version.revision-requested",
      "version.recorded",
      "version.approved",
      "step.finished",
      "version.recorded",
      "artifact-file.added",
      "version.revision-requested",
      "version.recorded",
      "version.approved",
      "step.finished",
      "flow-run.finished",
    ]);
    // The Orchestrator learns the finished version's files from step.finished
    // (spec 016, research R1): a form has none, a round's version its own.
    const finished = s
      .committed()
      .facts.filter((f) => f.type === "step.finished")
      .map((f) => (f.payload as { files: { path: string }[] }).files);
    expect(finished[0]?.map((f) => f.path)).toEqual(["fields.json"]);
    expect(finished[1]?.map((f) => f.path)).toEqual(["fields.json"]);
    expect((finished[1]?.[0] as { hash?: string } | undefined)?.hash).toMatch(
      /^sha256:[0-9a-f]{64}$/,
    );
    const art = await s.call("GET", `/artifacts/${artifact}`, "ana");
    expect(
      (art.body.flowRuns as { state: string }[]).map((r) => r.state),
    ).toEqual(["finished"]);
    const done = await s.call("GET", shape, "ana");
    expect(done.body.current).toBeNull();
    expect(done.body.content).toMatchObject({
      number: 2,
      approvals: [{ person: "ana", counts: true }],
    });
    expect(done.body.actions).toEqual([]);
    expect(JSON.stringify(s.answers)).not.toContain("sha256:");
  });

  test("a second flow starts on the artifact once the first finished; the same flow never again", async () => {
    const s = studio();
    await s.signIn("ana");
    const { flowRun, artifact } = await ideaAtShape(s);
    const going = await s.call("POST", "/flow-runs", "ana", {
      flow: "idea",
      artifact,
    });
    expect(going.body.error?.code).toBe("flow-run-going");
    await s.endItem(s.work()[0]?.event.id as string, {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    });
    const shape = `/flow-runs/${flowRun}/steps/shape`;
    const current = await s.call("GET", shape, "ana");
    await s.call("POST", `/flow-runs/${flowRun}/steps/shape/reactions`, "ana", {
      version: 1,
      reaction: "approve",
      selectionRevision: current.body.selectionRevision,
    });
    const again = await s.call("POST", "/flow-runs", "ana", {
      flow: "idea",
      artifact,
    });
    expect(again.body.error?.code).toBe("flow-already-ran");
    const second = await s.call("POST", "/flow-runs", "ana", {
      flow: "review",
      artifact,
    });
    expect(second.status).toBe(201);
    const runs = (await s.call("GET", `/artifacts/${artifact}`, "ana")).body
      .flowRuns as { ordinal: number }[];
    expect(runs.map((r) => r.ordinal)).toEqual([1, 2]);
  });
});
