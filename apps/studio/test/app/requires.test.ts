// A flow that requires other flows, through the API on the fakes
// (specs/009-flow-requires: User Stories 1 and 3; SC-001, SC-003; CI-001,
// CI-002, CI-004).
import { describe, expect, test } from "bun:test";
import { type Body, type Studio, studio } from "./harness.ts";

/** A one-step form that one person finishes. */
const form = (id: string, requires?: readonly string[]) => ({
  version: 1,
  id,
  name: id.toUpperCase(),
  ...(requires === undefined ? {} : { requires }),
  steps: [
    {
      id: "note",
      name: "Note",
      skills: { revision: "revise-note" },
      fields: [
        {
          name: "note",
          component: "text",
          props: { label: "Note" },
          readOnly: true,
        },
      ],
      rule: { minPeople: 1 },
    },
  ],
});

/** Studio with `note`, `other` and `follow`, which requires `note`, beside the harness's flows. */
async function withFlows(
  extra: readonly ReturnType<typeof form>[] = [],
): Promise<Studio> {
  const s = studio();
  s.workspace.files.flows.push(
    ...[form("note"), form("other"), form("follow", ["note"]), ...extra].map(
      (parsed) => ({ file: `${parsed.id}.yaml`, content: { parsed } }),
    ),
  );
  await s.signIn("ana");
  return s;
}

const start = (s: Studio, flow: string, artifact?: string) =>
  s.call("POST", "/flow-runs", "ana", {
    flow,
    ...(artifact === undefined ? {} : { artifact }),
  });

/** Starts `flow` and approves its one step, so its flow run finishes. */
async function finish(s: Studio, flow: string, artifact?: string) {
  const started = await start(s, flow, artifact);
  expect(started.status).toBe(201);
  const reacted = await s.call(
    "POST",
    `/flow-runs/${started.body.flowRun}/steps/note/reactions`,
    "ana",
    { version: 1, reaction: "approve" },
  );
  expect(reacted.body).toEqual({ state: "finished" });
  return started.body as { artifact: string; flowRun: string };
}

/** The refusal's code and problems, after checking nothing was recorded. */
async function refused(s: Studio, flow: string, artifact?: string) {
  const before = JSON.stringify(s.committed());
  const answer = await start(s, flow, artifact);
  expect(answer.status).toBe(409);
  expect(JSON.stringify(s.committed())).toBe(before);
  return {
    code: answer.body.error?.code,
    problems: answer.body.error?.problems,
  };
}

const artifactOf = async (s: Studio, id: string) =>
  (await s.call("GET", `/artifacts/${id}`, "ana")).body;

type Startable = {
  id: string;
  name: string;
  canStart: boolean;
  reason?: { code: string; missing?: string[] };
};

describe("starting a flow that requires others", () => {
  test("a flow with requirements never starts on a new artifact (CI-001)", async () => {
    const s = await withFlows();
    expect(await refused(s, "follow")).toEqual({
      code: "requirements-unmet",
      problems: ["note"],
    });
    expect((await start(s, "note")).status).toBe(201);
  });

  test("refused where only another flow finished; started once the required flow finished (CI-002)", async () => {
    const s = await withFlows();
    const { artifact } = await finish(s, "other");
    expect(await refused(s, "follow", artifact)).toEqual({
      code: "requirements-unmet",
      problems: ["note"],
    });
    const noted = await finish(s, "note");
    expect((await start(s, "follow", noted.artifact)).status).toBe(201);
  });

  test("while the required flow is going, a flow run is going comes first", async () => {
    const s = await withFlows();
    const going = await start(s, "note");
    expect(
      await refused(s, "follow", going.body.artifact as string),
    ).toMatchObject({ code: "flow-run-going" });
  });

  test("a flow that requires two names only the one missing", async () => {
    const s = await withFlows([form("both", ["note", "other"])]);
    const { artifact } = await finish(s, "other");
    expect(await refused(s, "both", artifact)).toEqual({
      code: "requirements-unmet",
      problems: ["note"],
    });
  });

  test("a flow never starts again on an artifact where it ran (CI-004)", async () => {
    const s = await withFlows();
    const { artifact } = await finish(s, "note");
    expect(await refused(s, "note", artifact)).toMatchObject({
      code: "flow-already-ran",
    });
    const followed = await finish(s, "follow", artifact);
    expect(await refused(s, "follow", followed.artifact)).toMatchObject({
      code: "flow-already-ran",
    });
  });
});

describe("reading what can start", () => {
  test("flows give their requirements; artifacts the flows that ran on them", async () => {
    const s = await withFlows();
    const flows = (await s.call("GET", "/flows", "ana")).body.flows as {
      id: string;
      requires: string[];
    }[];
    expect(flows.find((f) => f.id === "follow")?.requires).toEqual(["note"]);
    expect(flows.find((f) => f.id === "note")?.requires).toEqual([]);
    const { artifact } = await finish(s, "other");
    const going = await start(s, "note");
    const listed = (await s.call("GET", "/artifacts", "ana")).body
      .artifacts as Body[];
    expect(listed.find((a) => a.id === artifact)?.flows).toEqual([
      { id: "other", name: "OTHER", finished: true },
    ]);
    expect(listed.find((a) => a.id === going.body.artifact)?.flows).toEqual([
      { id: "note", name: "NOTE", finished: false },
    ]);
    expect(listed[0]?.startable).toBeUndefined();
  });

  test("an artifact's startable flows agree with the start, in every state (SC-003)", async () => {
    const states: Record<string, (s: Studio) => Promise<string>> = {
      "another flow finished": async (s) => (await finish(s, "other")).artifact,
      "the required flow going": async (s) =>
        (await start(s, "note")).body.artifact as string,
      "the required flow finished": async (s) =>
        (await finish(s, "note")).artifact,
      "both finished": async (s) => {
        const { artifact } = await finish(s, "note");
        await finish(s, "follow", artifact);
        return artifact;
      },
    };
    for (const [state, build] of Object.entries(states)) {
      const s = await withFlows();
      const options = (await artifactOf(s, await build(s)))
        .startable as Startable[];
      const flows = (await s.call("GET", "/flows", "ana")).body.flows as Body[];
      expect(options.map((o) => o.id)).toEqual(
        flows.map((f) => f.id as string),
      );
      for (const option of options) {
        // Each start on a fresh Studio in the same state, so one start does not change the next.
        const t = await withFlows();
        const artifact = await build(t);
        const answer = await start(t, option.id, artifact);
        expect([state, option.id, answer.status]).toEqual([
          state,
          option.id,
          option.canStart ? 201 : 409,
        ]);
        expect(answer.body.error?.code).toBe(option.reason?.code);
        if (option.reason?.code === "requirements-unmet")
          expect(answer.body.error?.problems).toEqual(option.reason.missing);
      }
    }
  });

  test("on an artifact where only another flow finished: the reasons", async () => {
    const s = await withFlows();
    const { artifact } = await finish(s, "other");
    const options = (await artifactOf(s, artifact)).startable as Startable[];
    expect(options.find((o) => o.id === "follow")).toMatchObject({
      canStart: false,
      reason: { code: "requirements-unmet", missing: ["note"] },
    });
    expect(options.find((o) => o.id === "other")).toMatchObject({
      canStart: false,
      reason: { code: "flow-already-ran" },
    });
    expect(options.find((o) => o.id === "note")).toEqual({
      id: "note",
      name: "NOTE",
      canStart: true,
    });
  });

  test("with an invalid catalog an artifact still answers, with nothing to start", async () => {
    const s = await withFlows();
    const { artifact } = await finish(s, "note");
    s.workspace.files.catalog = { unreadable: "broken" };
    const view = await artifactOf(s, artifact);
    expect(view.startable).toEqual([]);
    expect(view.flows).toEqual([{ id: "note", name: "NOTE", finished: true }]);
  });
});
