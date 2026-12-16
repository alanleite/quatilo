import { expect, test } from "bun:test";
import type { Step } from "../../src/domain/api.ts";
import { artifactName } from "../../src/domain/artifacts.ts";
import {
  afterFinished,
  board,
  canStartNew,
  catalogRows,
  displayTitle,
  flowRows,
  homeProgress,
  journey,
  journeyText,
  latestRerun,
  latestRun,
  meter,
  nextAction,
  openCandidates,
  openForMe,
  pathProgress,
  rerunOptions,
  ruleProgress,
  sectionArtifacts,
  sectionCounts,
  stageCounts,
  stageOf,
  stagePills,
  titleOf,
  titleRequest,
  titlesFor,
  titlesToRead,
  withTitles,
} from "../../src/domain/cycle.ts";
import {
  isNavigation,
  type Navigation,
  readNavigation,
} from "../../src/domain/navigation.ts";
import {
  closed,
  cycleArtifacts,
  cycleFlows,
  cycleNavigationSource,
  deciding,
  decisionStep,
  empty,
  fixing,
  framed,
  registering,
  registerStep,
  reopenedBet,
  specifying,
  specStep,
} from "../../src/testing/cycle-fixtures.ts";
import { failedStep, openStep } from "../../src/testing/fixtures.ts";

const navigation = ((): Navigation => {
  const read = readNavigation(cycleNavigationSource);
  if (!isNavigation(read)) throw new Error(read.problems.join("; "));
  return read;
})();
const stage = (id: string) => {
  const found = navigation.stages.find((s) => s.id === id);
  if (found === undefined) throw new Error(id);
  return found;
};

test("path states use observed steps and facts, not assumed approvals", () => {
  const rules = [
    { label: "Spec", flow: "change", step: "spec" },
    { label: "Plan", flow: "change", step: "plan" },
    {
      label: "Execution",
      started: "execution-run.started",
      finished: "execution-run.finished",
    },
    {
      label: "Review",
      started: "execution-review.wait-changed",
      finished: "pull-request.merged",
    },
    { label: "Docs" },
  ];
  const base = {
    artifact: specifying.id,
    time: "2026-12-09T10:00:00Z",
    executionRun: "new",
  };
  expect(
    pathProgress(rules, specifying, null).map((item) => item.state),
  ).toEqual(["current", "waiting", "unknown", "unknown", "unknown"]);
  expect(
    pathProgress(rules, specifying, [
      { ...base, position: "1", type: "execution-run.started" },
      {
        ...base,
        position: "2",
        type: "execution-review.wait-changed",
        waiting: true,
      },
      {
        ...base,
        position: "3",
        type: "execution-review.wait-changed",
        waiting: false,
      },
    ]).map((item) => item.state),
  ).toEqual(["current", "waiting", "current", "unknown", "unknown"]);
});

test("a merge from an older execution never completes the new execution's path", () => {
  const base = { artifact: specifying.id, time: "2026-12-09T10:00:00Z" };
  const rules = [
    {
      label: "Merge",
      started: "execution-review.wait-changed",
      finished: "pull-request.merged",
    },
  ];
  const events = [
    {
      ...base,
      position: "1",
      type: "execution-run.started",
      executionRun: "old",
    },
    {
      ...base,
      position: "2",
      type: "pull-request.merged",
      executionRun: "old",
    },
    {
      ...base,
      position: "3",
      type: "execution-run.started",
      executionRun: "new",
    },
  ];
  expect(pathProgress(rules, specifying, events)[0]?.state).toBe("waiting");
  expect(
    pathProgress(rules, specifying, [
      ...events,
      {
        ...base,
        position: "4",
        type: "execution-run.stopped",
        executionRun: "new",
      },
    ])[0]?.state,
  ).toBe("blocked");
});

test("a workspace execution-step path follows starts, results and returns", () => {
  const base = {
    artifact: specifying.id,
    time: "2026-12-09T10:00:00Z",
    executionRun: "run",
  };
  const rules = [{ label: "Review", executionStep: "review-go" }];
  const started = { ...base, position: "1", type: "execution-run.started" };
  const review = {
    ...base,
    position: "2",
    type: "execution-step.started",
    step: "review-go",
  };
  const done = {
    ...base,
    position: "3",
    type: "execution-step.ended",
    step: "review-go",
    outcome: "done",
  };
  const returned = {
    ...base,
    position: "4",
    type: "execution-step.sent-back",
    from: "merge",
    to: "implement",
  };
  expect(pathProgress(rules, specifying, [started, review])[0]?.state).toBe(
    "current",
  );
  expect(
    pathProgress(rules, specifying, [started, review, done])[0]?.state,
  ).toBe("done");
  expect(
    pathProgress(rules, specifying, [started, review, done, returned])[0]
      ?.state,
  ).toBe("waiting");
});

test("home distinguishes active review waits, ended waits and unread activity", () => {
  const base = {
    artifact: empty.id,
    time: "2026-12-09T10:00:00Z",
    executionRun: "x",
  };
  const started = { ...base, position: "1", type: "execution-run.started" };
  const waiting = {
    ...base,
    position: "2",
    type: "execution-review.wait-changed",
    waiting: true,
  };
  const ended = {
    ...base,
    position: "3",
    type: "execution-review.wait-changed",
    waiting: false,
  };
  expect(
    homeProgress(
      [empty],
      [{ artifact: empty.id, events: [started, waiting] }],
    )[0],
  ).toMatchObject({ waiting: true, moving: true });
  expect(
    homeProgress(
      [empty],
      [{ artifact: empty.id, events: [started, waiting, ended] }],
    )[0],
  ).toMatchObject({ waiting: false, moving: true });
  expect(
    homeProgress([empty], [{ artifact: empty.id, events: null }])[0],
  ).toMatchObject({ waiting: false, unread: true });
});

test("an open step waits for a person rather than moving forward", () => {
  expect(
    homeProgress([deciding], [{ artifact: deciding.id, events: [] }])[0]
      ?.moving,
  ).toBe(false);
  expect(
    homeProgress([specifying], [{ artifact: specifying.id, events: [] }])[0]
      ?.moving,
  ).toBe(true);
});

test("an artifact is in the stage of its latest flow run, or in none", () => {
  expect(latestRun(deciding)?.flow.id).toBe("bet");
  expect(stageOf(navigation, registering)?.id).toBe("ideation");
  expect(stageOf(navigation, framed)?.id).toBe("ideation");
  expect(stageOf(navigation, deciding)?.id).toBe("upstream");
  expect(stageOf(navigation, fixing)?.id).toBe("upstream");
  expect(stageOf(navigation, closed)?.id).toBe("learning");
  expect(stageOf(navigation, empty)).toBeNull();
});

test("Home counts artifacts per stage and per column; a coming stage has no number", () => {
  const counts = stageCounts(navigation, cycleFlows, cycleArtifacts);
  expect(
    counts.map((c) => [
      c.stage.id,
      c.total,
      c.rows.map((r) => [r.label, r.count]),
    ]),
  ).toEqual([
    [
      "ideation",
      2,
      [
        ["Register the idea", 1],
        ["Frame the bet", 0],
        ["Finished", 1],
      ],
    ],
    [
      "upstream",
      3,
      [
        ["Test the riskiest assumption", 0],
        ["Decide", 1],
        ["Thin spec", 1],
        ["Plan", 0],
        ["Other steps", 1],
        ["Finished", 0],
      ],
    ],
    ["downstream", null, []],
    [
      "learning",
      1,
      [
        ["Read the result", 0],
        ["Finished", 1],
      ],
    ],
  ]);
});

test("a board places each artifact in its running step's column, Other steps, or Finished", () => {
  const columns = board(
    navigation,
    stage("upstream"),
    cycleFlows,
    cycleArtifacts,
    artifactName,
  );
  expect(columns.map((c) => c.id)).toEqual([
    "bet.evidence",
    "bet.decision",
    "change.spec",
    "change.plan",
    "other",
    "finished",
  ]);
  const decide = columns[1]?.cards[0];
  expect(decide).toMatchObject({
    artifact: deciding.id,
    flowRun: "r3b",
    step: "decision",
    state: "open",
    version: 2,
    note: null,
  });
  expect(columns[2]?.cards[0]).toMatchObject({ state: "writing" });
  expect(columns[4]?.cards.map((c) => c.artifact)).toEqual([fixing.id]);
  const ideation = board(
    navigation,
    stage("ideation"),
    cycleFlows,
    cycleArtifacts,
    artifactName,
  );
  expect(ideation.map((c) => c.id)).toEqual([
    "idea.register",
    "idea.frame",
    "finished",
  ]);
  expect(ideation[2]?.cards[0]).toMatchObject({
    artifact: framed.id,
    state: "finished",
    step: "frame",
    note: "Next: Bet",
  });
  const learning = board(
    navigation,
    stage("learning"),
    cycleFlows,
    cycleArtifacts,
    artifactName,
  );
  expect(learning[1]?.cards[0]?.note).toBe("The journey ended here");
});

test("after a finished flow: the next journey flow, the end, or outside the journey", () => {
  expect(afterFinished(navigation, cycleFlows, "bet")).toBe("Next: Change");
  expect(afterFinished(navigation, cycleFlows, "learning")).toBe(
    "The journey ended here",
  );
  expect(afterFinished(navigation, cycleFlows, "fix")).toBe(
    "Outside the journey",
  );
});

test("sections list the artifacts whose latest flow is theirs, newest first", () => {
  const changes = stage("upstream").sections[1];
  if (changes === undefined) throw new Error("no section");
  expect(sectionArtifacts(changes, cycleArtifacts).map((a) => a.id)).toEqual([
    specifying.id,
  ]);
  expect(sectionCounts(navigation, cycleArtifacts)).toEqual({
    "ideation/ideas": 2,
    "upstream/bets": 1,
    "upstream/changes": 1,
    "upstream/fixes": 1,
    "learning/learnings": 1,
  });
});

test("a start button shows only for a flow that requires none", () => {
  const [fix, change] = stage("upstream").start;
  if (fix === undefined || change === undefined) throw new Error("no start");
  expect(canStartNew(cycleFlows, fix)).toBe(true);
  expect(canStartNew(cycleFlows, change)).toBe(false);
  expect(canStartNew(cycleFlows, { label: "X", flow: "missing" })).toBe(false);
});

test("the journey: finished, running, blocked with what must finish, and other flows", () => {
  const path = journey(navigation, cycleFlows, deciding);
  expect(path.entries.map((e) => [e.flow, journeyText(e.state)])).toEqual([
    ["idea", "Finished"],
    ["bet", "Decide · step 2 of 2"],
    ["change", "Waits for Bet to finish"],
    ["learning", "Waits for Change to finish"],
  ]);
  const going = journey(navigation, cycleFlows, {
    ...fixing,
    flows: [
      ...fixing.flows,
      { id: "idea", name: "Idea", finished: true },
      { id: "bet", name: "Bet", finished: true },
    ],
  });
  expect(journeyText(going.entries[2]?.state ?? { kind: "can-start" })).toBe(
    "Waits for the flow run going here to finish.",
  );
  expect(path.entries[1]).toMatchObject({ flowRun: "r3b", step: "decision" });
  expect(path.others).toEqual([]);
  const idle = journey(navigation, cycleFlows, framed);
  expect(idle.entries.map((e) => journeyText(e.state))).toEqual([
    "Finished",
    "Can start",
    "Waits for Bet to finish",
    "Waits for Change to finish",
  ]);
  expect(idle.entries[0]).toMatchObject({ step: "frame" });
  const lane = journey(navigation, cycleFlows, fixing);
  expect(lane.others.map((e) => [e.flow, journeyText(e.state)])).toEqual([
    ["fix", "Describe the fix · step 1 of 2"],
  ]);
  const unknown = journey(navigation, cycleFlows, { ...framed, startable: [] });
  expect(journeyText(unknown.entries[1]?.state ?? { kind: "can-start" })).toBe(
    "Studio did not say whether it can start here.",
  );
  const refusedOther = journey(navigation, cycleFlows, {
    ...framed,
    startable: (framed.startable ?? []).map((o) =>
      o.id === "bet"
        ? { ...o, canStart: false, reason: { code: "x", message: "Not now." } }
        : o,
    ),
  });
  expect(
    journeyText(refusedOther.entries[1]?.state ?? { kind: "can-start" }),
  ).toBe("Not now.");
});

test("the next action: open, wait, ask again, start, or nothing left", () => {
  const open = nextAction(
    deciding,
    journey(navigation, cycleFlows, deciding),
    decisionStep(null),
  );
  expect(open).toMatchObject({
    kind: "open",
    label: "Open Decide",
    flowRun: "r3b",
    step: "decision",
  });
  const onlyComment: Step = { ...decisionStep(null), actions: ["comment"] };
  expect(
    nextAction(deciding, journey(navigation, cycleFlows, deciding), onlyComment)
      .kind,
  ).toBe("wait");
  expect(
    nextAction(deciding, journey(navigation, cycleFlows, deciding), null).kind,
  ).toBe("open");
  expect(
    nextAction(specifying, journey(navigation, cycleFlows, specifying), null),
  ).toMatchObject({ kind: "wait", text: "AI is writing Thin spec." });
  const failing = {
    ...deciding,
    flowRuns: deciding.flowRuns.map((r) =>
      r.state === "running"
        ? {
            ...r,
            steps: r.steps.map((s) =>
              s.id === "decision" ? { ...s, state: "failed" as const } : s,
            ),
          }
        : r,
    ),
  };
  expect(
    nextAction(failing, journey(navigation, cycleFlows, failing), failedStep()),
  ).toMatchObject({ kind: "retry", label: "Ask AI again" });
  expect(
    nextAction(failing, journey(navigation, cycleFlows, failing), null).kind,
  ).toBe("wait");
  expect(
    nextAction(framed, journey(navigation, cycleFlows, framed), null),
  ).toEqual({
    kind: "start",
    label: "Start Bet",
    text: "Bet can start on this artifact.",
    flow: "bet",
  });
  expect(
    nextAction(closed, journey(navigation, cycleFlows, closed), null),
  ).toEqual({
    kind: "none",
    text: "Every flow of the journey finished here.",
  });
  const stuck = { ...framed, startable: [] };
  expect(
    nextAction(stuck, journey(navigation, cycleFlows, stuck), null),
  ).toEqual({
    kind: "none",
    text: "No flow of the journey can start here now.",
  });
});

test("the rule's progress names what is missing", () => {
  expect(ruleProgress(decisionStep("ana"))).toBe(
    "1 of 2 people · missing engineering",
  );
  expect(ruleProgress(decisionStep(null))).toBe(
    "0 of 2 people · missing product and engineering",
  );
  const met = decisionStep("ana");
  expect(ruleProgress({ ...met, rule: { ...met.rule, met: true } })).toBe(
    "1 of 2 people · rule met",
  );
});

test("Home lists the open steps the caller can act on, not reacted first, and counts unread ones", () => {
  const candidates = openCandidates(cycleArtifacts);
  expect(candidates.map((c) => c.step)).toEqual([
    "describe",
    "decision",
    "register",
  ]);
  const fixStep: Step = {
    ...decisionStep(null),
    artifact: fixing.id,
    flowRun: "r5",
    step: {
      ...decisionStep(null).step,
      id: "describe",
      name: "Describe the fix",
    },
    actions: ["save-input", "comment"],
  };
  const byStep = new Map<string, Step | null>([
    ["describe", fixStep],
    ["decision", decisionStep("ana")],
    ["register", null],
  ]);
  const list = openForMe(
    navigation,
    "ana",
    cycleArtifacts,
    candidates.map((candidate) => ({
      candidate,
      step: byStep.get(candidate.step) ?? null,
    })),
    artifactName,
  );
  expect(list.unread).toBe(1);
  const decide = candidates[1];
  if (decide === undefined) throw new Error("no candidate");
  expect(
    list.items.map((i) => [i.stepName, i.status, i.place, i.mine]),
  ).toEqual([
    ["Describe the fix", "Fill your required inputs to react", null, null],
    ["Decide", "You approved version 2", { index: 2, total: 4 }, "approve"],
  ]);
  expect(list.items[1]?.rule).toBe("1 of 2 people · missing engineering");
  const notMine = openForMe(
    navigation,
    "bea",
    cycleArtifacts,
    [{ candidate: decide, step: decisionStep(null) }],
    artifactName,
  );
  expect(notMine.items[0]?.status).toBe("Not reacted yet");
  expect(notMine.items[0]?.kind).toBe("Approval");
  const nothing = openForMe(
    navigation,
    "ana",
    cycleArtifacts,
    [
      {
        candidate: decide,
        step: { ...decisionStep(null), actions: [] },
      },
    ],
    artifactName,
  );
  expect(nothing.items).toEqual([]);
});

test("a title comes from the named field: snapshot, read-only value, own input, history", () => {
  expect(titleOf(registerStep("Pay by Pix in installments"), null)).toEqual({
    title: "Pay by Pix in installments",
    final: true,
  });
  expect(titleOf(registerStep("  \nFirst line\nsecond"), "pitch").title).toBe(
    "First line",
  );
  const long = "x".repeat(100);
  expect(titleOf(registerStep(long), null).title).toBe(`${"x".repeat(79)}…`);
  expect(titleOf(decisionStep(null), null)).toEqual({
    title: "Build it with a reduced scope.",
    final: false,
  });
  expect(titleOf(openStep({ which: "Two partners" }), "which-partner")).toEqual(
    {
      title: "Two partners",
      final: false,
    },
  );
  expect(titleOf(openStep(), "which-partner").title).toBe("None yet");
  expect(titleOf(openStep(), "nothing")).toEqual({ title: null, final: false });
  const noFields = registerStep("x");
  expect(
    titleOf({ ...noFields, step: { ...noFields.step, fields: [] } }, null),
  ).toEqual({ title: null, final: true });
});

test("the title read: the title flow's run, or none where it never ran", () => {
  expect(titleRequest(navigation, framed)).toEqual({
    artifact: framed.id,
    flowRun: "r2",
    step: "register",
  });
  expect(titleRequest(navigation, fixing)).toBeNull();
  expect(titleRequest(navigation, empty)).toBeNull();
  expect(titleRequest({ ...navigation, title: null }, framed)).toBeNull();
});

test("the title cache keeps finished titles, reads the rest again, and is emptied for another account", () => {
  const start = titlesFor(null, "ana");
  expect(titlesToRead(start, navigation, cycleArtifacts).length).toBe(5);
  const read = withTitles(start, [
    { artifact: framed.id, read: { title: "Pix", final: true } },
    { artifact: registering.id, read: { title: "Draft", final: false } },
  ]);
  expect(
    titlesToRead(read, navigation, cycleArtifacts).map((r) => r.artifact),
  ).toEqual([registering.id, deciding.id, specifying.id, closed.id]);
  expect(displayTitle(read)(framed)).toBe("Pix");
  expect(displayTitle(read)(registering)).toBe("Draft");
  expect(displayTitle(read)(empty)).toBe(artifactName(empty));
  const refused = withTitles(read, [{ artifact: registering.id, read: null }]);
  expect(displayTitle(refused)(registering)).toBe(artifactName(registering));
  expect(
    titlesToRead(refused, navigation, cycleArtifacts).map((r) => r.artifact),
  ).toContain(registering.id);
  expect(titlesFor(read, "ana")).toBe(read);
  const other = titlesFor(read, "bea");
  expect(other).toEqual({ account: "bea", titles: {} });
  expect(displayTitle(other)(framed)).toBe(artifactName(framed));
  expect(displayTitle(null)(framed)).toBe(artifactName(framed));
});

test("the meter counts read-only fields with a value and their words, minutes rounded up", () => {
  const fields = (step: Step) =>
    (step.current?.fields ?? []).map((f) => ({
      readOnly: f.readOnly,
      value: (f.readOnly ? f.value : f.input) ?? null,
    }));
  expect(meter(navigation, "change", "spec", fields(specStep(290)))).toEqual({
    fields: 3,
    words: 290,
    minutes: 2,
    maxWords: 500,
    thin: true,
    text: "Thin spec · 3 fields · 290 words · 2 min read",
  });
  expect(
    meter(navigation, "change", "spec", fields(specStep(620))),
  ).toMatchObject({
    thin: false,
    minutes: 4,
    text: "Long spec · 3 fields · 620 words · 4 min read · over 500 words",
  });
  expect(
    meter(navigation, "change", "spec", [{ readOnly: true, value: "one" }])
      ?.text,
  ).toBe("Thin spec · 1 field · 1 word · 1 min read");
  expect(meter(navigation, "change", "plan", fields(specStep(10)))).toBeNull();
  expect(
    meter(navigation, "change", "spec", [{ readOnly: true, value: null }]),
  ).toBeNull();
});

test("How it works: journey flows first, requirements, form or AI, rules, and hidden starts", () => {
  const rows = flowRows(cycleFlows, navigation);
  expect(rows.map((r) => [r.id, r.place, r.stage])).toEqual([
    ["idea", 1, "Ideation"],
    ["bet", 2, "Upstream"],
    ["change", 3, "Upstream"],
    ["learning", 4, "Learning"],
    ["fix", null, "Upstream"],
  ]);
  expect(rows[1]?.requires).toEqual(["Idea"]);
  expect(rows[0]?.steps).toEqual([
    {
      id: "register",
      name: "Register the idea",
      kind: "Form: people fill it",
      rule: "1 person · any role",
    },
    {
      id: "frame",
      name: "Frame the bet",
      kind: "AI writes it",
      rule: "1 person · product",
    },
  ]);
  expect(rows[1]?.steps[0]?.rule).toBe("2 people · product, engineering");
  expect(rows.filter((r) => r.hiddenStart).map((r) => r.id)).toEqual([
    "change",
  ]);
  expect(flowRows(cycleFlows, null).map((r) => r.id)).toEqual([
    "bet",
    "change",
    "fix",
    "idea",
    "learning",
  ]);
  expect(
    catalogRows({
      components: {
        textarea: {
          description: "Several lines.",
          value: "value",
          props: {
            label: { type: "string", required: true },
            value: { type: "string" },
          },
        },
        number: { description: "A number.", value: "value", props: {} },
      },
    }),
  ).toEqual([
    { name: "number", description: "A number.", props: "" },
    {
      name: "textarea",
      description: "Several lines.",
      props: "label (string, required), value (string, the value)",
    },
  ]);
});

test("rerunOptions lists the ended execution runs newest first, with whether the caller may run each again (specs/036-rerun-execution)", () => {
  const run = (
    id: string,
    state: "going" | "finished" | "cancelled" | "stopped",
    canRestart: boolean,
  ) => ({
    id,
    execution: { id: "implement", name: "Implement", version: 1 },
    state,
    kind: state === "stopped" ? "merge" : null,
    startedAt: "t",
    endedAt: null,
    restart: canRestart
      ? ({ canRestart: true } as const)
      : ({
          canRestart: false,
          reason: { code: "role-required", message: "no role" },
        } as const),
  });
  const base = cycleArtifacts[0] as NonNullable<(typeof cycleArtifacts)[0]>;
  expect(rerunOptions({ ...base, executionRuns: undefined })).toEqual([]);
  expect(
    rerunOptions({
      ...base,
      executionRuns: [
        run("11111111-a", "finished", true),
        run("22222222-b", "stopped", false),
        run("33333333-c", "going", false),
      ],
    }),
  ).toEqual([
    {
      run: "22222222-b",
      label: "Implement · 22222222",
      state: "Stopped · merge",
      canRestart: false,
      reason: "no role",
    },
    {
      run: "11111111-a",
      label: "Implement · 11111111",
      state: "Finished",
      canRestart: true,
      reason: null,
    },
  ]);
  expect(
    latestRerun({
      ...base,
      executionRuns: [
        run("11111111-a", "finished", true),
        run("33333333-c", "going", false),
      ],
    }),
  ).toBeNull();
  expect(
    latestRerun({
      ...base,
      executionRuns: [
        run("33333333-c", "cancelled", true),
        run("11111111-a", "finished", true),
      ],
    })?.run,
  ).toBe("11111111-a");
  expect(latestRerun({ ...base, executionRuns: [] })).toBeNull();
});

const stages = [
  "Request",
  "Plan",
  "Execution",
  "Reviews",
  "PR",
  "Merge",
  "Docs and Status",
];

test("stage pills: green for done, blue for the one current stage, grey for the rest", () => {
  const pills = stagePills(stages, [
    { label: "Request", state: "done" },
    { label: "Plan", state: "current" },
    { label: "Execution", state: "current" },
    { label: "Reviews", state: "waiting" },
    { label: "PR", state: "unknown" },
  ]);
  expect(pills.map((p) => [p.label, p.tone, p.current])).toEqual([
    ["Request", "green", false],
    ["Plan", "grey", false],
    ["Execution", "blue", true],
    ["Reviews", "grey", false],
    ["PR", "grey", false],
    ["Merge", "grey", false],
    ["Docs and Status", "grey", false],
  ]);
  expect(pills.filter((p) => p.tone === "blue")).toHaveLength(1);
  expect(pills.map((p) => p.description).slice(0, 4)).toEqual([
    "Request: done",
    "Plan: in progress",
    "Execution: current stage",
    "Reviews: not reached yet",
  ]);
});

test("stage pills with nothing current have no blue pill", () => {
  const pills = stagePills(stages, [{ label: "Request", state: "done" }]);
  expect(pills.some((p) => p.current || p.tone === "blue")).toBe(false);
});

test("after a rerun is asked, Reviews, PR and Merge are grey and Execution is the current stage", () => {
  const rules = [
    {
      label: "Execution",
      started: "execution-run.started",
      finished: "execution-run.finished",
    },
    { label: "Reviews", executionStep: "review-go" },
    {
      label: "PR",
      started: "pull-request.branch-updated",
      finished: "pull-request.merged",
    },
    {
      label: "Merge",
      started: "execution-review.wait-changed",
      finished: "pull-request.merged",
    },
  ];
  const base = {
    artifact: specifying.id,
    time: "2026-12-09T10:00:00Z",
    executionRun: "old",
  };
  const events = [
    { ...base, position: "1", type: "execution-run.started" },
    {
      ...base,
      position: "2",
      type: "execution-step.ended",
      step: "review-go",
      outcome: "done",
    },
    { ...base, position: "3", type: "pull-request.branch-updated" },
    {
      ...base,
      position: "4",
      type: "execution-review.wait-changed",
      waiting: true,
    },
    { ...base, position: "5", type: "execution-run.restart-requested" },
  ];
  const progress = pathProgress(rules, specifying, events);
  expect(progress.map((p) => p.state)).toEqual([
    "current",
    "waiting",
    "waiting",
    "waiting",
  ]);
  expect(
    stagePills(["Execution", "Reviews", "PR", "Merge"], progress).map(
      (p) => p.tone,
    ),
  ).toEqual(["blue", "grey", "grey", "grey"]);
  const restarted = [
    ...events,
    {
      ...base,
      position: "6",
      type: "execution-run.started",
      executionRun: "new",
    },
  ];
  expect(
    pathProgress(rules, specifying, restarted).map((p) => p.state),
  ).toEqual(["current", "waiting", "waiting", "waiting"]);
});

test("a reopened flow: the journey follows the newer run, and a superseded run outside the journey says so (specs/110-reopen-step)", () => {
  const path = journey(navigation, cycleFlows, reopenedBet);
  expect(path.entries[1]).toMatchObject({
    flow: "bet",
    flowRun: "r7c",
    step: "decision",
  });
  expect(journeyText(path.entries[1]?.state ?? { kind: "can-start" })).toBe(
    "Decide · step 2 of 2",
  );
  expect(path.others).toEqual([]);
  const [lane] = fixing.flowRuns;
  if (lane === undefined) throw new Error("fixture");
  const reopenedLane = journey(navigation, cycleFlows, {
    ...fixing,
    flowRuns: [
      { ...lane, state: "superseded", supersededBy: "r5b" },
      { ...lane, id: "r5b", ordinal: 2 },
    ],
  });
  expect(
    reopenedLane.others.map((e) => [e.flowRun, journeyText(e.state)]),
  ).toEqual([
    ["r5", "Superseded by a reopening"],
    ["r5b", "Describe the fix · step 1 of 2"],
  ]);
  expect(reopenedLane.others[0]?.state).toEqual({
    kind: "superseded",
    by: "r5b",
  });
  expect(nextAction(reopenedBet, path, decisionStep("ana"))).toMatchObject({
    kind: "open",
    flowRun: "r7c",
    step: "decision",
  });
});
