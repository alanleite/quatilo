// Running an execution again (specs/036-rerun-execution): Studio's
// `execution-run.restart-requested` fact, written by a person, and the
// `restart` cause of the Orchestrator's `execution-run.started`.
import { describe, expect, test } from "bun:test";
import { validateEventForWrite } from "../src/index";
import { ids, type RawEvent } from "./fixtures";

const executionRun = "0193a1f0-0000-7000-8000-0000000000e1";

function restartRequested(): RawEvent {
  return {
    id: ids.sample,
    type: "execution-run.restart-requested",
    version: 1,
    time: "2026-12-10T12:00:00Z",
    producer: "studio",
    actor: { kind: "person", id: "caio" },
    artifact: "artifact-1",
    payload: {
      executionRun,
      execution: "implement",
      mode: "from-scratch",
      note: "Use the new endpoint.",
      roles: ["engineering"],
    },
  };
}

function runStarted(cause: unknown): RawEvent {
  return {
    id: ids.sample,
    type: "execution-run.started",
    version: 1,
    time: "2026-12-10T12:00:01Z",
    producer: "orchestrator",
    actor: { kind: "component", id: "orchestrator" },
    artifact: "artifact-1",
    flowRun: "flow-run-1",
    payload: {
      executionRun: "0193a1f0-0000-7000-8000-0000000000e2",
      execution: { id: "implement", name: "Implement", version: 1 },
      branch: "quatilo/artifact-1",
      cause,
    },
  };
}

const payloadOf = (patch: Record<string, unknown>): RawEvent => {
  const event = restartRequested();
  return {
    ...event,
    payload: { ...(event.payload as Record<string, unknown>), ...patch },
  };
};

describe("execution-run.restart-requested", () => {
  test("a person's request, with or without a note, is accepted", () => {
    expect(validateEventForWrite(restartRequested()).ok).toBe(true);
    expect(validateEventForWrite(payloadOf({ note: null })).ok).toBe(true);
    expect(validateEventForWrite(payloadOf({ mode: "continue" })).ok).toBe(
      true,
    );
  });

  test("an unknown mode, an empty note, a missing run or an extra field is refused", () => {
    for (const patch of [
      { mode: "later" },
      { note: "" },
      { executionRun: "not-a-uuid" },
      { extra: true },
    ])
      expect(validateEventForWrite(payloadOf(patch)).ok).toBe(false);
  });

  test("only a person may ask, and the artifact is required", () => {
    expect(
      validateEventForWrite({
        ...restartRequested(),
        actor: { kind: "component", id: "studio" },
      }).ok,
    ).toBe(false);
    const { artifact: _, ...withoutArtifact } = restartRequested();
    expect(validateEventForWrite(withoutArtifact).ok).toBe(false);
  });

  test("only Studio produces it", () => {
    expect(
      validateEventForWrite({ ...restartRequested(), producer: "orchestrator" })
        .ok,
    ).toBe(false);
  });
});

describe("execution-run.started cause", () => {
  test("a listener or a restart request starts a run", () => {
    expect(
      validateEventForWrite(runStarted({ kind: "listener", listener: "plan" }))
        .ok,
    ).toBe(true);
    expect(
      validateEventForWrite(
        runStarted({ kind: "restart", executionRun, by: "caio" }),
      ).ok,
    ).toBe(true);
  });

  test("a restart cause without the run or the person, or with a listener, is refused", () => {
    for (const cause of [
      { kind: "restart", by: "caio" },
      { kind: "restart", executionRun },
      { kind: "restart", executionRun, by: "caio", listener: "plan" },
      { kind: "other" },
    ])
      expect(validateEventForWrite(runStarted(cause)).ok).toBe(false);
  });
});
