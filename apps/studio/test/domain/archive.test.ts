// Archiving and bringing back an artifact (specs/037-artifact-archive):
// the pure decisions and the change they make.
import { describe, expect, test } from "bun:test";
import {
  archiveArtifact,
  hasArchiveBlockers,
  unarchiveArtifact,
} from "../../src/domain/archive.ts";
import { isRefusal } from "../../src/domain/errors.ts";
import { startRefusal } from "../../src/domain/requires.ts";
import {
  type Artifact,
  applyChanges,
  type Decided,
  type FlowRun,
} from "../../src/domain/run.ts";
import { idea } from "../../src/testing/fixtures.ts";

const now = "2026-12-10T12:00:00.000Z";
const id = "0193a1f0-0000-7000-8000-0000000000aa";

test("archive blockers do not treat malformed execution endings as matches", () => {
  const started = { type: "execution-run.started", payload: {} };
  const ended = { type: "execution-run.finished", payload: {} };
  expect(hasArchiveBlockers("a", [], [started, ended], [], [], [])).toBe(true);
  expect(hasArchiveBlockers("a", [], [], [], [], [])).toBe(false);
});

const finishedRun = {
  id: "run-1",
  artifact: "a",
  ordinal: 1,
  flow: idea,
  state: "finished",
  currentStep: 0,
  startedBy: "ana",
  startedAt: "2026-12-09T00:00:00.000Z",
  finishedAt: "2026-12-09T01:00:00.000Z",
  steps: [],
  versions: [],
  inputs: [],
  comments: [],
  reactions: [],
  rounds: [],
} as unknown as FlowRun;

const active: Artifact = {
  id: "a",
  createdBy: "ana",
  createdAt: "2026-12-08T00:00:00.000Z",
  title: "Checkout is slow",
  titleEditedByPerson: true,
  tags: [],
  currentFlowRun: null,
  archivedAt: null,
  archivedBy: null,
  library: { files: [], revision: 0 },
  runs: [finishedRun],
};

const decided = (value: Decided | ReturnType<typeof archiveArtifact>) => {
  if (isRefusal(value)) throw new Error(value.message);
  return value;
};

describe("archiving", () => {
  test("a flow waiting for a person can be archived", () => {
    const waiting: Artifact = {
      ...active,
      currentFlowRun: "run-1",
      runs: [
        {
          ...finishedRun,
          state: "running",
          finishedAt: null,
          steps: [
            { index: 0, state: "open", currentVersion: 1, currentRound: null },
          ],
        },
      ],
    };
    expect(
      isRefusal(archiveArtifact({ artifact: waiting, person: "ana", now, id })),
    ).toBe(false);
  });

  test("an idle artifact is archived, with who and when", () => {
    const result = decided(
      archiveArtifact({ artifact: active, person: "ana", now, id }),
    );
    expect(result.changes).toEqual([
      {
        kind: "set-artifact-archived",
        artifact: "a",
        archivedAt: now,
        by: "ana",
      },
    ]);
    expect(result.facts).toEqual([
      {
        id,
        type: "artifact.archived",
        version: 1,
        time: now,
        producer: "studio",
        actor: { kind: "person", id: "ana" },
        artifact: "a",
        payload: {},
      },
    ]);
    expect(result.work).toEqual([]);
  });

  test("an artifact with a writing flow is refused with a clear message", () => {
    const going = { ...active, currentFlowRun: "run-2" };
    const result = archiveArtifact({ artifact: going, person: "ana", now, id });
    expect(result).toMatchObject({
      kind: "refusal",
      code: "artifact-busy",
      message: expect.stringContaining("work or processing"),
    });
  });

  test("an archived artifact is not archived again", () => {
    const archived = { ...active, archivedAt: now, archivedBy: "ana" };
    expect(
      archiveArtifact({ artifact: archived, person: "caio", now, id }),
    ).toMatchObject({ kind: "refusal", code: "artifact-archived" });
  });

  test("bringing back an active artifact is refused", () => {
    expect(
      unarchiveArtifact({ artifact: active, person: "ana", now, id }),
    ).toMatchObject({ kind: "refusal", code: "artifact-not-archived" });
  });

  test("any person may archive and bring back, whatever their roles", () => {
    for (const person of ["ana", "caio", "someone-with-no-role"]) {
      const archived = applyChanges(
        active,
        decided(archiveArtifact({ artifact: active, person, now, id })).changes,
      );
      expect(archived.archivedBy).toBe(person);
      const back = decided(
        unarchiveArtifact({ artifact: archived, person, now, id }),
      );
      expect(back.facts[0]).toMatchObject({
        type: "artifact.unarchived",
        actor: { kind: "person", id: person },
        time: now,
      });
    }
  });

  test("archiving and bringing back leave everything else identical", () => {
    const before = structuredClone(active);
    const archived = applyChanges(
      active,
      decided(archiveArtifact({ artifact: active, person: "ana", now, id }))
        .changes,
    );
    expect(archived).toEqual({ ...before, archivedAt: now, archivedBy: "ana" });
    const back = applyChanges(
      archived,
      decided(
        unarchiveArtifact({ artifact: archived, person: "caio", now, id }),
      ).changes,
    );
    expect(back).toEqual(before);
    expect(active).toEqual(before);
  });

  test("a flow cannot start on an archived artifact", () => {
    const archived = { ...active, archivedAt: now, archivedBy: "ana" };
    const review = { ...idea, id: "review", requires: [] };
    expect(startRefusal(review, archived)?.code).toBe("artifact-archived");
    expect(startRefusal(review, active)).toBeNull();
  });
});
