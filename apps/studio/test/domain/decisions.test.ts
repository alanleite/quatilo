// Decisions on values that the API cannot reach (CI-004): a valid result for
// a round that is not the step's current one records no version.
import { describe, expect, test } from "bun:test";
import { recordAttemptEnd, startFlowRun } from "../../src/domain/decisions.ts";
import { isRefusal } from "../../src/domain/errors.ts";
import { applyChanges } from "../../src/domain/run.ts";
import { context, flowOf, ideaYaml } from "../../src/testing/fixtures.ts";

const valid = {
  fields: [
    {
      name: "problem",
      component: "textarea",
      props: { label: "Problem" },
      readOnly: true,
      required: true,
      value: "Slow",
    },
    {
      name: "audience",
      component: "textarea",
      props: { label: "Audience" },
      readOnly: true,
      required: true,
      value: "Buyers",
    },
  ],
};

describe("recording a result", () => {
  const flow = flowOf({ ...ideaYaml, steps: [ideaYaml.steps[1]] });
  const started = startFlowRun(
    { artifact: null, flow, person: "ana" },
    context(),
  );
  if (isRefusal(started)) throw new Error(started.message);
  const artifact = applyChanges(
    {
      id: "",
      createdBy: "",
      createdAt: "",
      title: null,
      titleEditedByPerson: false,
      tags: [],
      archivedAt: null,
      archivedBy: null,
      library: { files: [], revision: 0 },
      currentFlowRun: null,
      runs: [],
    },
    started.changes,
  );
  const workItem = started.work[0]?.event.id as string;
  const ended = {
    workItem,
    item: "completed" as const,
    attempt: 1,
    files: [
      { path: "fields.json", hash: `sha256:${"a".repeat(64)}`, size: 10 },
    ],
    ran: null,
    attempts: [],
  };
  const observed = { missing: [], fields: { parsed: valid } };

  test("a valid result of the current round becomes version 1", () => {
    const decided = recordAttemptEnd(artifact, ended, observed, context());
    expect(decided.changes.map((c) => c.kind)).toContain("insert-version");
  });

  test("the version keeps what the result says ran, or null when it says nothing", () => {
    const ran = {
      model: "opencode-go/claude-haiku-5-5",
      thinking: "low",
      fallback: "usage-limit" as const,
    };
    const versionOf = (decided: ReturnType<typeof recordAttemptEnd>) =>
      decided.changes.flatMap((c) =>
        c.kind === "insert-version" ? [c.version] : [],
      )[0];
    expect(
      versionOf(
        recordAttemptEnd(artifact, { ...ended, ran }, observed, context()),
      )?.ran,
    ).toEqual(ran);
    expect(
      versionOf(recordAttemptEnd(artifact, ended, observed, context()))?.ran,
    ).toBeNull();
  });

  test("an output that lists fields.json twice is invalid, and the round is enqueued again", () => {
    const twice = {
      ...ended,
      files: [
        ...ended.files,
        { path: "fields.json", hash: `sha256:${"b".repeat(64)}`, size: 10 },
      ],
    };
    const decided = recordAttemptEnd(artifact, twice, observed, context());
    expect(decided.changes.map((c) => c.kind)).not.toContain("insert-version");
    const input = (decided.work[0]?.event.payload ?? {}) as {
      input?: { problems?: string[] };
    };
    expect(input.input?.problems).toEqual([
      "the output lists fields.json more than once",
    ]);
  });

  test("a valid result of a round that is no longer the step's current one records no version", () => {
    const run = artifact.runs[0];
    const step = run?.steps[0];
    if (run === undefined || step === undefined) throw new Error("no step");
    const moved = applyChanges(artifact, [
      {
        kind: "set-step",
        flowRun: run.id,
        step: { ...step, currentRound: "00000000-0000-4000-8000-0000000000aa" },
      },
    ]);
    const decided = recordAttemptEnd(moved, ended, observed, context());
    expect(decided.changes.map((c) => c.kind)).toEqual(["set-round-item"]);
    expect(decided.facts).toEqual([]);
    expect(decided.work).toEqual([]);
  });
});
