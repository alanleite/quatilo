// Whether a flow can start on an artifact, and the flows that ran on it
// (specs/009-flow-requires, data-model.md "Start rule").
import { expect, test } from "bun:test";
import type { Flow } from "../../src/domain/flow.ts";
import {
  artifactFlows,
  startable,
  startRefusal,
} from "../../src/domain/requires.ts";
import type { Artifact, FlowRun } from "../../src/domain/run.ts";
import { idea } from "../../src/testing/fixtures.ts";

const flowOf = (id: string, requires: readonly string[] = [], name = id) =>
  ({ ...idea, id, name, requires }) as Flow;

const runOf = (flow: Flow, state: FlowRun["state"]) =>
  ({ id: `${flow.id}-${state}`, flow, state }) as unknown as FlowRun;

const artifactOf = (runs: readonly FlowRun[]): Artifact => ({
  id: "a",
  createdBy: "ana",
  createdAt: "2026-12-08T00:00:00.000Z",
  title: null,
  titleEditedByPerson: false,
  tags: [],
  archivedAt: null,
  archivedBy: null,
  library: { files: [], revision: 0 },
  currentFlowRun: runs.find((r) => r.state === "running")?.id ?? null,
  runs,
});

const code = (flow: Flow, artifact: Artifact | null) =>
  startRefusal(flow, artifact)?.code ?? "starts";

test("the order: a flow run going, then already ran, then the requirements", () => {
  const note = flowOf("note");
  const follow = flowOf("follow", ["note"]);
  expect(code(note, null)).toBe("starts");
  expect(code(follow, null)).toBe("requirements-unmet");
  expect(startRefusal(follow, null)?.problems).toEqual(["note"]);
  expect(code(follow, artifactOf([runOf(note, "running")]))).toBe(
    "flow-run-going",
  );
  expect(code(note, artifactOf([runOf(note, "finished")]))).toBe(
    "flow-already-ran",
  );
  expect(code(follow, artifactOf([runOf(note, "finished")]))).toBe("starts");
  expect(code(follow, artifactOf([runOf(flowOf("other"), "finished")]))).toBe(
    "requirements-unmet",
  );
});

test("any finished run of the required id meets it, whatever its version", () => {
  const old = { ...flowOf("note"), version: 1 } as Flow;
  const follow = flowOf("follow", ["note"]);
  expect(code(follow, artifactOf([runOf(old, "finished")]))).toBe("starts");
});

test("the flows that ran, in the order of their first run, with the latest name", () => {
  const artifact = artifactOf([
    runOf(flowOf("b", [], "B one"), "finished"),
    runOf(flowOf("a"), "finished"),
    runOf(flowOf("b", [], "B two"), "running"),
  ]);
  expect(artifactFlows(artifact)).toEqual([
    { id: "b", name: "B two", finished: true },
    { id: "a", name: "a", finished: true },
  ]);
});

test("startable gives a reason only to the flows that cannot start, and the missing ids only for requirements", () => {
  const artifact = artifactOf([runOf(flowOf("other"), "finished")]);
  expect(
    startable(
      [flowOf("follow", ["note", "other"]), flowOf("other"), flowOf("note")],
      artifact,
    ),
  ).toEqual([
    {
      id: "follow",
      name: "follow",
      canStart: false,
      reason: {
        code: "requirements-unmet",
        message:
          "the flow follow requires note to finish on this artifact first",
        missing: ["note"],
      },
    },
    {
      id: "other",
      name: "other",
      canStart: false,
      reason: {
        code: "flow-already-ran",
        message:
          "the flow other already ran on this artifact; a flow runs once on an artifact",
      },
    },
    { id: "note", name: "note", canStart: true },
  ]);
});
