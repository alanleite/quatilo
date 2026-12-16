import { describe, expect, test } from "bun:test";
import { validateEventForWrite } from "@quatilo/contracts";
import {
  andThen,
  type Decided,
  dispatch,
  sessionEnded,
} from "../../src/domain/decisions.ts";
import type { StepOutcome } from "../../src/domain/outcome.ts";
import { type ExecutionRun, needsDispatch } from "../../src/domain/run.ts";
import {
  context,
  executionOf,
  hashOf,
  implementYaml,
  listener,
  started,
} from "../../src/testing/fixtures.ts";

const versions = [
  {
    name: "change-spec",
    flow: "change",
    step: "spec",
    flowRun: "fr-change",
    version: 1,
    files: [{ path: "fields.json", hash: hashOf(1) }],
  },
  {
    name: "change-plan",
    flow: "change",
    step: "plan",
    flowRun: "fr-change",
    version: 2,
    files: [{ path: "fields.json", hash: hashOf(2) }],
  },
];
const ok = {
  approval: { versions },
  setup: [],
  models: {
    model: "openrouter/vendor/model-a",
    fallback: { model: "openrouter/vendor/fallback" },
  },
};

let clock = 0;
const ctx = () => {
  clock += 1;
  return context(undefined, 2000 + clock * 20);
};

const go = (d: Decided) =>
  needsDispatch(d.run) ? andThen(d, (r) => dispatch(r, ok, ctx(), null)) : d;

const end = (d: Decided, outcome: StepOutcome) =>
  go(
    andThen({ run: d.run, facts: [], work: [] }, (r) =>
      sessionEnded(
        r,
        {
          workItem: r.waiting as string,
          outcome,
          fact: "10000000-0000-4000-8000-00000000ffff",
        },
        ctx(),
      ),
    ),
  );

const types = (d: Decided) => d.facts.map((f) => f.type);
const failed = (reason: string): StepOutcome => ({ outcome: "failed", reason });
const done: StepOutcome = { outcome: "done" };

function expectValid(d: Decided) {
  for (const e of [...d.facts, ...d.work]) {
    const checked = validateEventForWrite(e);
    expect(checked.ok ? "ok" : JSON.stringify(checked.refusal)).toBe("ok");
  }
}

describe("starting and dispatching (FR-006, FR-009)", () => {
  test("a started run dispatches its first step as one session.run with the branch and the approved versions", () => {
    const d = go(started("art-1", "fr-1"));
    expectValid(d);
    expect(types(d)).toEqual([
      "execution-run.started",
      "execution-step.started",
    ]);
    expect(d.run.branch).toBe("quatilo/art-1");
    const work = d.work[0] as Record<string, unknown> & {
      payload: Record<string, unknown>;
    };
    expect(work.type).toBe("session.run");
    expect(work.artifact).toBe("art-1");
    expect(work.flowRun).toBe("fr-1");
    expect(work.payload.code).toEqual({
      branch: "quatilo/art-1",
      prepare: "continue",
    });
    expect(work.payload.versions).toEqual(
      versions.map((v) => ({
        name: v.name,
        version: v.version,
        files: v.files,
      })),
    );
    expect(work.payload.session).toMatchObject({
      skill: "implement-plan",
      model: "openrouter/vendor/model-a",
      contextLimit: 200000,
      timeoutSeconds: 1800,
    });
    expect(work.payload.session).not.toHaveProperty("preview");
    expect(work.payload.input).toMatchObject({
      step: "implement",
      artifact: "art-1",
      branch: "quatilo/art-1",
      sentBack: null,
      notes: [],
    });
    expect(
      String((work.payload.session as { instructions: string }).instructions),
    ).toContain("outcome.json");
    expect(d.run.waiting).toBe(work.id as string);
  });

  test("dispatches only the current workspace step's preview ports", () => {
    const step = implementYaml.steps[1];
    const execution = executionOf({
      ...implementYaml,
      steps: [
        implementYaml.steps[0],
        { ...step, session: { ...step?.session, preview: [3000, 5173] } },
        implementYaml.steps[2],
      ],
    });
    const run = started("art-preview", "fr-preview");
    const first = go({ ...run, run: { ...run.run, execution } });
    expect(first.work[0]).not.toHaveProperty("payload.session.preview");
    const second = end(first, done);
    expectValid(second);
    expect(second.work[0]).toMatchObject({
      payload: { session: { preview: [3000, 5173] } },
    });
  });

  test("a refused approval cancels the run and enqueues nothing (CI-001)", () => {
    const d = andThen(started(), (r) =>
      dispatch(
        r,
        {
          approval: { refused: "stale" },
          setup: [],
          models: {
            model: "openrouter/vendor/model-a",
            fallback: { model: "openrouter/vendor/fallback" },
          },
        },
        ctx(),
        null,
      ),
    );
    expectValid(d);
    expect(d.work).toEqual([]);
    expect(d.run.state).toBe("cancelled");
    expect(d.run.ended).toEqual({
      kind: "approval",
      reason: "stale",
      need: null,
    });
  });

  test("a setup problem at the run's start cancels it before any session", () => {
    const d = andThen(started(), (r) =>
      dispatch(
        r,
        { approval: { versions }, setup: ["no token"], models: null },
        ctx(),
        null,
      ),
    );
    expect(d.work).toEqual([]);
    expect(d.run.ended).toMatchObject({ kind: "setup", reason: "no token" });
  });
});

describe("how a step ends (FR-010, FR-011)", () => {
  test("done goes to the next step; a validation failure goes back with the reason and the count", () => {
    const first = go(started());
    const validating = end(first, done);
    expect(validating.run.step).toBe(1);
    const back = end(validating, failed("2 tests fail"));
    expectValid(back);
    expect(types(back)).toEqual([
      "execution-step.ended",
      "execution-step.sent-back",
      "execution-step.started",
    ]);
    expect(back.run.step).toBe(0);
    expect(back.run.returns).toEqual({ implement: 1 });
    const work = back.work[0] as {
      payload: { input: { sentBack: unknown }; code: unknown };
    };
    expect(work.payload.input.sentBack).toEqual({
      from: "validate",
      reason: "2 tests fail",
      returns: 1,
      max: 3,
    });
    expect(work.payload.code).toEqual({
      branch: "quatilo/art-1",
      prepare: "continue",
    });
  });

  test("past the limit the run is cancelled with the last failure", () => {
    let d = go(started());
    for (let i = 0; i < 3; i += 1) d = end(end(d, done), failed(`fail ${i}`));
    expect(d.run.returns).toEqual({ implement: 3 });
    d = end(end(d, done), failed("fail 3"));
    expect(d.run.state).toBe("cancelled");
    expect(d.run.ended).toEqual({
      kind: "limit",
      reason:
        "the step implement reached its limit of 3 returns; the last failure: fail 3",
      need: null,
    });
    expect(d.work).toEqual([]);
  });

  test("a step with no onFail cancels on failure; needs cancels with what it needs", () => {
    const noOnFail = end(go(started()), failed("cannot build"));
    expect(noOnFail.run.ended).toEqual({
      kind: "failed",
      reason: "cannot build",
      need: null,
    });
    const needs = end(go(started()), {
      outcome: "needs",
      need: "plan-change",
      reason: "the plan names a missing service",
    });
    expect(needs.run.state).toBe("cancelled");
    expect(needs.run.ended).toEqual({
      kind: "needs",
      reason: "the plan names a missing service",
      need: "plan-change",
    });
    expect(types(needs)).toEqual([
      "execution-step.ended",
      "execution-run.cancelled",
    ]);
  });

  test("an end that is not the one the run waits for, or comes after it ended, starts nothing", () => {
    const d = go(started());
    const foreign = sessionEnded(
      d.run,
      {
        workItem: "10000000-0000-4000-8000-00000000aaaa",
        outcome: done,
        fact: "f",
      },
      ctx(),
    );
    expect(foreign.run).toBe(d.run);
    const cancelled = end(d, { outcome: "needs", need: "input", reason: "x" });
    const late = sessionEnded(
      cancelled.run,
      { workItem: d.run.waiting as string, outcome: done, fact: "f" },
      ctx(),
    );
    expect(late.run).toBe(cancelled.run);
  });

  test("the end of an older start after the run moved on is recorded and starts nothing", () => {
    const d = go(started());
    const item = d.run.waiting as string;
    const moved: ExecutionRun = {
      ...d.run,
      waiting: "10000000-0000-4000-8000-00000000bbbb",
    };
    const late = sessionEnded(
      moved,
      {
        workItem: item,
        outcome: done,
        fact: "f",
        files: [{ path: "late.txt", hash: hashOf(3), size: 1 }],
      },
      ctx(),
    );
    expect(types(late)).toEqual(["execution-step.ended"]);
    expect(late.run.step).toBe(0);
    expect(late.run.starts[0]?.files).toEqual([]);
    expect(late.work).toEqual([]);
  });

  test("the listener names the run's cause and the execution keeps its version", () => {
    const d = started();
    expect(d.run.cause).toMatchObject({
      kind: "listener",
      listener: listener.id,
    });
    expect(d.run.notes).toEqual([]);
    expect(d.run.execution).toEqual(executionOf(implementYaml));
  });
});
