import { expect, test } from "bun:test";
import { apiRefusal } from "../../src/domain/api.ts";
import {
  reasonLimit,
  reasonProblem,
  reopenAnswered,
  reopenCancelled,
  reopenClosed,
  reopenConfirmed,
  reopenedFrom,
  reopenExplanation,
  reopenings,
  reopenOffer,
  reopenOpened,
  reopenRefusalText,
  reopenTyped,
  runTag,
  stepReopenOffer,
  supersededBy,
  supersededNotice,
} from "../../src/domain/reopen.ts";
import { reopenedBet } from "../../src/testing/cycle-fixtures.ts";
import {
  finishedStep,
  ideaArtifact,
  reopenableStep,
  reopenedArtifact,
  reopenedRunId,
  reopenReason,
  reopenRefusals,
  supersededRunId,
} from "../../src/testing/fixtures.ts";

const [superseded, newer] = reopenedArtifact.flowRuns;
if (superseded === undefined || newer === undefined)
  throw new Error("the fixture has two runs");

test("the step page offers Reopen only where Studio gave `reopen`, and says why not in plain words", () => {
  expect(stepReopenOffer(finishedStep())).toEqual({ kind: "none" });
  expect(stepReopenOffer(reopenableStep())).toEqual({
    kind: "can",
    explanation: reopenExplanation,
  });
  expect(
    stepReopenOffer(reopenableStep(reopenRefusals["artifact-frozen"])),
  ).toEqual({
    kind: "cannot",
    note: "A pull request of this artifact merged, so the artifact is frozen; a further change is a new artifact.",
  });
  expect(reopenOffer(reopenRefusals["execution-run-going"])).toMatchObject({
    kind: "cannot",
    note: expect.stringContaining("An execution holds this artifact"),
  });
  expect(reopenOffer(reopenRefusals["role-required"])).toEqual({
    kind: "cannot",
    note: "You hold none of the roles this flow lets reopen a step.",
  });
  expect(
    reopenOffer({
      canReopen: false,
      reason: { code: "something-new", message: "Not now, for a new reason." },
    }),
  ).toEqual({ kind: "cannot", note: "Not now, for a new reason." });
});

test("a refused reopening reads as the reopening's words, else the general ones", () => {
  expect(
    reopenRefusalText(apiRefusal(409, "artifact-archived", "archived")),
  ).toBe(
    "This artifact is archived. Choose Unarchive before reopening a step.",
  );
  expect(reopenRefusalText(apiRefusal(409, "flow-run-not-newest", "x"))).toBe(
    "Only a step of the artifact's newest flow run can be reopened.",
  );
  expect(reopenRefusalText(apiRefusal(409, "step-not-finished", "x"))).toBe(
    "Only a finished step can be reopened.",
  );
  expect(reopenRefusalText(apiRefusal(403, "role-required", "x"))).toBe(
    "You hold none of the roles this flow lets reopen a step.",
  );
  expect(reopenRefusalText(apiRefusal(0, "unreachable", ""))).toBe(
    "Studio does not answer. Check that Quatilo is running.",
  );
});

test("a reason is required, trimmed, and at most 10,000 characters", () => {
  expect(reasonLimit).toBe(10_000);
  expect(reasonProblem("")).toBe("Write why you reopen this step.");
  expect(reasonProblem(" \n\t ")).toBe("Write why you reopen this step.");
  expect(reasonProblem(`  ${"a".repeat(reasonLimit)}  `)).toBeNull();
  expect(reasonProblem("a".repeat(reasonLimit + 1))).toBe(
    "Keep the reason within 10,000 characters; it has 10,001.",
  );
});

test("the reason form opens, refuses an empty reason, sends the trimmed one once, and closes when Studio reopened", () => {
  const opened = reopenOpened(reopenClosed);
  expect(opened.open).toBe(true);
  expect(reopenConfirmed(reopenClosed).send).toBeNull();
  const empty = reopenConfirmed(reopenTyped(opened, "   "));
  expect(empty).toEqual({
    form: {
      open: true,
      reason: "   ",
      sending: false,
      error: "Write why you reopen this step.",
    },
    send: null,
  });
  const sent = reopenConfirmed(
    reopenTyped(opened, "  The plan missed a case. "),
  );
  expect(sent.send).toBe("The plan missed a case.");
  expect(sent.form.sending).toBe(true);
  expect(reopenConfirmed(sent.form).send).toBeNull();
  expect(reopenAnswered(sent.form, null)).toEqual(reopenClosed);
  const refused = reopenAnswered(
    sent.form,
    apiRefusal(
      409,
      "execution-run-going",
      "the execution run is still running",
    ),
  );
  expect(refused).toMatchObject({
    open: true,
    sending: false,
    reason: "  The plan missed a case. ",
    error: expect.stringContaining("An execution holds this artifact"),
  });
  expect(reopenCancelled(refused)).toMatchObject({ open: false, error: null });
});

test("a flow run's tag: going, finished or superseded", () => {
  expect(runTag(newer)).toEqual({ label: "Going", tone: "purple" });
  expect(runTag(superseded)).toEqual({ label: "Superseded", tone: "neutral" });
  expect(runTag({ ...newer, state: "finished" })).toEqual({
    label: "Finished",
    tone: "green",
  });
});

test("a superseded run links to the run that replaced it, at its current step", () => {
  expect(supersededBy(newer, reopenedArtifact)).toBeNull();
  expect(supersededBy(superseded, reopenedArtifact)).toEqual({
    text: "Superseded by a reopening; it no longer changes.",
    open: {
      flowRun: reopenedRunId,
      step: "shape",
      label: "Open flow run 2",
    },
  });
  expect(supersededBy(superseded, null)).toMatchObject({ open: null });
});

test("a run a reopening started says from which step, by whom, when and why", () => {
  expect(reopenedFrom(superseded, reopenedArtifact)).toBeNull();
  expect(reopenedFrom(ideaArtifact.flowRuns[0] ?? newer, ideaArtifact)).toBe(
    null,
  );
  expect(reopenedFrom(newer, reopenedArtifact)).toEqual({
    text: "Reopened from Shape the idea by bea on 2026-12-09 10:00 UTC",
    reason: reopenReason,
    flowRun: supersededRunId,
    step: "shape",
  });
  expect(
    reopenedFrom(
      {
        ...newer,
        reopened: {
          flowRun: "gone",
          step: "unknown-step",
          reason: "r",
          by: "bea",
          at: "",
        },
      },
      reopenedArtifact,
    )?.text,
  ).toBe("Reopened from unknown-step by bea");
});

test("the artifact's reopenings, newest first, with the run each superseded", () => {
  expect(reopenings(ideaArtifact)).toEqual([]);
  expect(reopenings(reopenedArtifact)).toEqual([
    {
      flowName: "Idea",
      run: { id: reopenedRunId, ordinal: 2 },
      superseded: { id: supersededRunId, ordinal: 1 },
      from: expect.objectContaining({ reason: reopenReason }),
    },
  ]);
  expect(
    reopenings(reopenedBet).map((r) => [r.run.id, r.from.text, r.from.step]),
  ).toEqual([
    ["r7c", "Reopened from Decide by bea on 2026-12-07 11:00 UTC", "decision"],
  ]);
});

test("the step page of a superseded run says so and opens the same step in the newer run", () => {
  expect(supersededNotice(newer, "describe")).toBeNull();
  expect(supersededNotice(null, "describe")).toBeNull();
  expect(supersededNotice(superseded, "describe")).toEqual({
    text: "This flow run was superseded by a reopening; it no longer changes.",
    open: { flowRun: reopenedRunId, step: "describe" },
  });
  expect(
    supersededNotice({ ...superseded, supersededBy: null }, "describe"),
  ).toMatchObject({ open: null });
});
