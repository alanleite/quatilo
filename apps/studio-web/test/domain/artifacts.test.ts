import { expect, test } from "bun:test";
import type { Artifact } from "../../src/domain/api.ts";
import {
  archiveState,
  artifactName,
  artifactRows,
  chosenFlow,
  currentStep,
  finishedFlows,
  initials,
  moment,
  nextStep,
  renameAnswered,
  renameClosed,
  renameOpened,
  renameSubmitted,
  startOptions,
  stepNav,
} from "../../src/domain/artifacts.ts";
import {
  finishedIdeaArtifact,
  flows,
  ideaArtifact,
  otherArtifact,
} from "../../src/testing/fixtures.ts";

const bare: Artifact = {
  id: "aaaaaaaa-bbbb",
  createdBy: "bea",
  createdAt: "2026-12-08T15:00:00.000Z",
  flows: [],
  flowRuns: [],
};

const finished: Artifact = {
  ...ideaArtifact,
  id: "ffffffff-1",
  createdAt: "2026-12-07T10:00:00.000Z",
  flowRuns: ideaArtifact.flowRuns.map((r) => ({
    ...r,
    state: "finished" as const,
    finishedAt: "2026-12-07T11:00:00.000Z",
    steps: r.steps.map((s) => ({ ...s, state: "finished" as const })),
  })),
};

test("rows are newest first, named by their first flow and id, with what they are on", () => {
  const rows = artifactRows([finished, ideaArtifact, bare]);
  expect(rows.map((r) => r.name)).toEqual([
    "aaaaaaaa",
    "Idea · 3f2a1c9e",
    "Idea · ffffffff",
  ]);
  expect(rows.map((r) => r.status)).toEqual([
    "No flow run",
    "Idea: Shape the idea · Open",
    "Idea: finished",
  ]);
  expect(rows[1]?.open).toEqual({
    flowRun: ideaArtifact.flowRuns[0]?.id,
    step: "shape",
  });
  expect(rows[2]?.open).toBeNull();
  expect(rows.map((r) => r.tone)).toEqual(["neutral", "purple", "green"]);
  expect(artifactName(bare)).toBe("aaaaaaaa");
});

test("artifact names use the title returned by Studio", () => {
  expect(artifactName({ ...bare, title: "A change" })).toBe("A change");
  expect(artifactName({ ...bare, title: null })).toBe("aaaaaaaa");
});

test("a flow run is on its first unfinished step, else its last", () => {
  const run = ideaArtifact.flowRuns[0];
  if (!run) throw new Error("fixture");
  expect(currentStep(run)?.id).toBe("shape");
  expect(currentStep(finished.flowRuns[0] as never)?.id).toBe("shape");
  expect(stepNav(run, "describe").map((s) => [s.id, s.state, s.label])).toEqual(
    [
      ["describe", "active", "Finished"],
      ["shape", "waiting", "Open"],
    ],
  );
  expect(stepNav(run, "shape").map((s) => s.state)).toEqual(["done", "active"]);
});

test("a new artifact offers only flows without requirements; refused files are listed", () => {
  expect(startOptions(flows, null)).toEqual({
    flows: flows.flows.filter((f) => f.id === "idea"),
    reason: null,
    note: "Change starts only on an artifact where Idea finished; open that artifact to start it.",
    blocked: [],
    refused: flows.refused,
  });
  const onlyRequiring = {
    flows: flows.flows.filter((f) => f.id === "change"),
    refused: [],
  };
  expect(startOptions(onlyRequiring, null).flows).toEqual([]);
  expect(startOptions(onlyRequiring, null).reason).toContain(
    "open an artifact",
  );
});

test("an artifact offers what its startable list allows, and says why the others cannot start", () => {
  const done = startOptions(flows, finishedIdeaArtifact);
  expect(done.flows.map((f) => f.id)).toEqual(["change"]);
  expect(done.blocked).toEqual([
    {
      id: "idea",
      name: "Idea",
      why: "Already ran on this artifact; a flow runs once on an artifact.",
    },
  ]);
  const other = startOptions(flows, otherArtifact);
  expect(other.flows.map((f) => f.id)).toEqual(["idea"]);
  expect(other.blocked).toEqual([
    {
      id: "change",
      name: "Change",
      why: "Idea must finish on this artifact first.",
    },
  ]);
  const going = startOptions(flows, ideaArtifact);
  expect(going.flows).toEqual([]);
  expect(going.blocked).toEqual([]);
  expect(going.reason).toContain("A flow run is going");
  expect(
    startOptions(flows, { ...otherArtifact, startable: undefined }).flows,
  ).toEqual([]);
  expect(finishedFlows(finishedIdeaArtifact)).toEqual(["Idea"]);
  expect(finishedFlows(ideaArtifact)).toEqual([]);
});

test("a chosen flow no longer offered is not started; the first offered one is", () => {
  const done = startOptions(flows, finishedIdeaArtifact);
  expect(chosenFlow(done, "change")).toBe("change");
  expect(chosenFlow(done, "idea")).toBe("change");
  expect(chosenFlow(done, null)).toBe("change");
  expect(chosenFlow(startOptions(flows, ideaArtifact), "change")).toBeNull();
});

test("an empty or refused workspace says so", () => {
  expect(
    startOptions({ flows: [], refused: flows.refused }, null).reason,
  ).toContain("refused");
  expect(startOptions({ flows: [], refused: [] }, null).reason).toBe(
    "The workspace has no flow.",
  );
});

test("the step after a step, and none after the last", () => {
  const run = ideaArtifact.flowRuns[0];
  if (!run) throw new Error("fixture");
  expect(nextStep(run, "describe")).toBe("shape");
  expect(nextStep(run, "shape")).toBeNull();
  expect(nextStep(run, "nothing")).toBeNull();
});

test("initials and times", () => {
  expect(["ana", "ana.lima", "caio_reis", "x"].map(initials)).toEqual([
    "AN",
    "AL",
    "CR",
    "X",
  ]);
  expect(moment("2026-12-08T14:32:10.000Z")).toBe("2026-12-08 14:32");
});

test("an artifact can be archived only with no flow run going; an archived one says by whom and when (specs/037-artifact-archive)", () => {
  expect(archiveState(finishedIdeaArtifact)).toEqual({
    archived: false,
    canArchive: true,
    reason: null,
  });
  expect(archiveState(ideaArtifact)).toEqual({
    archived: false,
    canArchive: true,
    reason: null,
  });
  const archived = {
    ...finishedIdeaArtifact,
    archived: true,
    archivedAt: "2026-12-10T12:30:00.000Z",
    archivedBy: "bea",
  };
  expect(archiveState(archived)).toEqual({
    archived: true,
    text: "Archived by bea on 2026-12-10 12:30 UTC. It stays out of the artifacts list until someone chooses Unarchive.",
  });
  const options = startOptions(flows, archived);
  expect(options.flows).toEqual([]);
  expect(options.blocked).toEqual([]);
  expect(options.reason).toBe(
    "This artifact is archived; choose Unarchive to start a flow on it.",
  );
});

test("a blank title is not sent and says why; a valid one is trimmed and sent", () => {
  const blank = renameSubmitted({ ...renameOpened("Old"), draft: "   " });
  expect(blank.send).toBeNull();
  expect(blank.state.error).toBe("Write a title before you save.");
  expect(blank.state.draft).toBe("   ");
  const valid = renameSubmitted({
    ...renameOpened("Old"),
    draft: " New title ",
  });
  expect(valid.send).toBe("New title");
  expect(valid.state.sending).toBe(true);
});

test("a refused rename keeps the text and shows the refusal; an accepted one closes", () => {
  const sending = renameSubmitted({
    ...renameOpened("Old"),
    draft: "New",
  }).state;
  const refused = renameAnswered(sending, "Studio refused the title.");
  expect([
    refused.editing,
    refused.draft,
    refused.sending,
    refused.error,
  ]).toEqual([true, "New", false, "Studio refused the title."]);
  expect(renameAnswered(sending, null)).toEqual(renameClosed);
});
