// Running an execution again (specs/036-rerun-execution): a person's
// `execution-run.restart-requested` starts a new run with a new id, the same
// artifact, flow run and execution, its first session step from scratch,
// and leaves the run it names as it was.
import { describe, expect, test } from "bun:test";
import type { FactRead } from "../../src/app/handle-fact.ts";
import type { Event } from "../../src/domain/facts.ts";
import type { ExecutionRun } from "../../src/domain/run.ts";
import { implementYaml } from "../../src/testing/fixtures.ts";
import { done, orchestrator } from "./harness.ts";

type O = ReturnType<typeof orchestrator>;

let requests = 0;

/** Studio's fact of a person asking to run `run` again, as the fact log holds it. */
function requestOf(
  run: ExecutionRun,
  input: Readonly<{
    person?: string;
    roles?: readonly string[];
    mode?: string;
    note?: string | null;
    artifact?: string;
  }> = {},
): Event {
  requests += 1;
  return {
    id: `40000000-0000-4000-8000-${requests.toString(16).padStart(12, "0")}`,
    type: "execution-run.restart-requested",
    version: 1,
    time: "2026-12-10T12:00:00Z",
    producer: "studio",
    actor: { kind: "person", id: input.person ?? "caio" },
    artifact: input.artifact ?? run.artifact,
    payload: {
      executionRun: run.id,
      execution: run.execution.id,
      mode: input.mode ?? "from-scratch",
      note: input.note === undefined ? "Use the v2 endpoint." : input.note,
      roles: [...(input.roles ?? ["engineering"])],
    },
  };
}

/** Seeds the request as Studio records it, then lets the Orchestrator read it. */
async function ask(o: O, request: Event) {
  await o.seed([request]);
  await o.handle(request as unknown as FactRead);
}

/** A run on the artifact cancelled because its first step needs an input. */
async function cancelled(o: O, artifact: string): Promise<ExecutionRun> {
  await o.approve(artifact);
  await o.endWaiting({
    outcome: { outcome: "needs", need: "input", reason: "which endpoint?" },
  });
  const run = o.run();
  expect(run.state).toBe("cancelled");
  return run;
}

const byId = (o: O, id: string) => o.runs().find((r) => r.id === id);
const others = (o: O, id: string) => o.runs().filter((r) => r.id !== id);

describe("running an execution again from scratch", () => {
  test("a cancelled run starts again as a new run with the same inputs, and the earlier run stays as it was", async () => {
    const o = orchestrator();
    const before = await cancelled(o, "art-restart-1");
    const workBefore = o.work().length;
    const request = requestOf(before);
    await ask(o, request);
    expect(o.runs()).toHaveLength(2);
    expect(byId(o, before.id)).toEqual(before);
    const [again] = others(o, before.id);
    if (again === undefined) throw new Error("no new run");
    expect(again.id).not.toBe(before.id);
    expect(again).toMatchObject({
      artifact: before.artifact,
      flowRun: before.flowRun,
      branch: before.branch,
      state: "going",
      cause: {
        kind: "restart",
        executionRun: before.id,
        by: "caio",
        fact: request.id,
      },
      notes: [{ by: "caio", text: "Use the v2 endpoint." }],
    });
    expect(again.execution).toEqual(before.execution);
    expect(again.starts).toHaveLength(1);
    expect(again.starts[0]?.prepare).toBe("from-scratch");
    const item = o.work()[workBefore];
    expect(o.work()).toHaveLength(workBefore + 1);
    expect(item?.payload.code).toMatchObject({
      branch: before.branch,
      prepare: "from-scratch",
    });
    expect(item?.payload.versions).toEqual(o.work()[0]?.payload.versions);
    expect(
      (item?.payload.input as { notes?: unknown } | undefined)?.notes,
    ).toEqual([{ by: "caio", note: "Use the v2 endpoint." }]);
    const started = o
      .orchestratorFacts()
      .filter((f) => f.type === "execution-run.started")
      .at(-1);
    expect(started?.causedBy).toBe(request.id);
    expect(started?.payload).toMatchObject({
      executionRun: again.id,
      cause: { kind: "restart", executionRun: before.id, by: "caio" },
    });
  });

  test("later steps of the new run continue its branch; only the first starts from scratch", async () => {
    const o = orchestrator();
    const before = await cancelled(o, "art-restart-2");
    await ask(o, requestOf(before, { note: null }));
    const again = others(o, before.id)[0] as ExecutionRun;
    expect(again.notes).toEqual([]);
    await o.endItem(again.waiting as string, done);
    const next = byId(o, again.id) as ExecutionRun;
    expect(next.starts.map((s) => s.prepare)).toEqual([
      "from-scratch",
      "continue",
    ]);
  });

  test("a finished run starts again too, and every note on the artifact reaches the session in order", async () => {
    const o = orchestrator();
    const first = await cancelled(o, "art-restart-3");
    await ask(o, requestOf(first, { note: "First note." }));
    const second = others(o, first.id)[0] as ExecutionRun;
    await o.endItem(second.waiting as string, {
      outcome: { outcome: "failed", reason: "no" },
    });
    const ended = byId(o, second.id) as ExecutionRun;
    expect(ended.state).toBe("cancelled");
    await ask(o, requestOf(ended, { person: "dora", note: "Second note." }));
    const third = o
      .runs()
      .find((r) => r.id !== first.id && r.id !== second.id) as ExecutionRun;
    expect(third.notes).toEqual([
      { by: "caio", text: "First note." },
      { by: "dora", text: "Second note." },
    ]);
  });

  test("a run going is never started again, and a second request while the new run goes starts nothing", async () => {
    const o = orchestrator();
    await o.approve("art-restart-4");
    const going = o.run();
    await ask(o, requestOf(going));
    expect(o.runs()).toEqual([going]);
    expect(o.reports.at(-1)).toContain("going or stopped");
    o.reports.length = 0;
    const before = await (async () => {
      await o.endWaiting({
        outcome: { outcome: "needs", need: "input", reason: "x" },
      });
      return o.run();
    })();
    const request = requestOf(before);
    await ask(o, request);
    expect(o.runs()).toHaveLength(2);
    await ask(o, requestOf(before));
    expect(o.runs()).toHaveLength(2);
    expect(o.reports.at(-1)).toContain("going or stopped");
    await o.handle(request as unknown as FactRead);
    expect(o.runs()).toHaveLength(2);
  });

  test("continue, a person without a named role, another artifact's run or an unknown run start nothing", async () => {
    const o = orchestrator();
    const before = await cancelled(o, "art-restart-5");
    const workBefore = o.work().length;
    await ask(o, requestOf(before, { mode: "continue" }));
    expect(o.reports.at(-1)).toContain("not available yet");
    await ask(o, requestOf(before, { roles: ["product"] }));
    expect(o.reports.at(-1)).toContain("holds none of the roles");
    await o.db.transaction(async (tx) => {
      tx.state.knownArtifacts.add("art-other");
      return { commit: true, result: null };
    });
    await ask(o, requestOf(before, { artifact: "art-other" }));
    expect(o.reports.at(-1)).toContain("has no execution run");
    await ask(o, {
      ...requestOf(before),
      payload: {
        ...(requestOf(before).payload as Record<string, unknown>),
        executionRun: "50000000-0000-4000-8000-000000000001",
      },
    });
    expect(o.reports.at(-1)).toContain("has no execution run");
    expect(o.runs()).toEqual([before]);
    expect(o.work()).toHaveLength(workBefore);
  });

  test("the roles are those the execution names in the workspace now", async () => {
    const o = orchestrator();
    const before = await cancelled(o, "art-restart-6");
    o.workspace.content.executions = {
      "implement.yaml": { ...implementYaml, restart: { roles: ["product"] } },
    };
    await ask(o, requestOf(before, { roles: ["engineering"] }));
    expect(o.runs()).toHaveLength(1);
    await ask(o, requestOf(before, { roles: ["product"] }));
    expect(o.runs()).toHaveLength(2);
  });

  test("an execution missing from the workspace starts nothing", async () => {
    const o = orchestrator();
    const before = await cancelled(o, "art-restart-7");
    o.workspace.content.executions = {};
    await ask(o, requestOf(before));
    expect(o.runs()).toEqual([before]);
    expect(o.reports.join("\n")).toContain("missing or invalid");
  });

  test("the dispatch still requires the latest approved plan: a stale approval cancels the new run", async () => {
    const o = orchestrator();
    const before = await cancelled(o, "art-restart-8");
    const recorded = {
      id: "60000000-0000-4000-8000-000000000001",
      type: "version.recorded",
      version: 1,
      time: "2026-12-10T12:00:00Z",
      producer: "studio",
      actor: { kind: "component", id: "studio" },
      artifact: before.artifact,
      artifactVersion: `${before.flowRun}/plan/9`,
      flowRun: before.flowRun,
      payload: { step: "plan", number: 9, round: null, fields: 1, files: 1 },
    };
    await o.seed([recorded]);
    await ask(o, requestOf(before));
    const again = others(o, before.id)[0] as ExecutionRun;
    expect(again.state).toBe("cancelled");
    expect(again.ended?.kind).toBe("approval");
    expect(byId(o, before.id)).toEqual(before);
  });
});
