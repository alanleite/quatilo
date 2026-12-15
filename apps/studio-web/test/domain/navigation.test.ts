import { expect, test } from "bun:test";
import {
  isNavigation,
  namedFlows,
  readNavigation,
  resolveNavigation,
  stageOfFlow,
} from "../../src/domain/navigation.ts";

test("another workspace can name its own path and view labels", () => {
  const result = readNavigation(
    JSON.stringify({
      version: 1,
      journey: ["onboarding"],
      stages: [{ id: "work", label: "Work" }],
      path: ["Apply", "Verify", "Welcome"],
      workLabel: "Application",
      executionLabel: "Provisioning",
    }),
  );
  expect(result).toMatchObject({
    path: ["Apply", "Verify", "Welcome"],
    workLabel: "Application",
    executionLabel: "Provisioning",
  });
});

test("a path rule must name both a flow and a step", () => {
  const result = readNavigation(
    JSON.stringify({
      version: 1,
      journey: ["onboarding"],
      stages: [{ id: "work", label: "Work" }],
      pathRules: [{ label: "Verify", flow: "onboarding" }],
    }),
  );
  expect(isNavigation(result)).toBe(false);
  if (!isNavigation(result))
    expect(result.problems.join(" ")).toContain(
      "flow and step must be given together",
    );
});

import { cycleFlows } from "../../src/testing/cycle-fixtures.ts";
import { flows as exampleFlows } from "../../src/testing/fixtures.ts";

const valid = {
  version: 1,
  primaryAction: { label: "New idea", flow: "idea" },
  title: { flow: "idea", step: "register" },
  journey: ["idea", "bet", "change", "learning"],
  stages: [
    {
      id: "ideation",
      label: "Ideation",
      sections: [{ id: "ideas", label: "Ideas", flows: ["idea"] }],
      board: [
        { flow: "idea", step: "register" },
        { flow: "idea", step: "frame" },
      ],
    },
    {
      id: "upstream",
      label: "Upstream",
      sections: [{ id: "bets", label: "Bets", flows: ["bet", "change"] }],
      board: [{ flow: "bet", step: "decision" }],
      start: [{ label: "New fix", flow: "fix" }],
    },
    { id: "downstream", label: "Downstream", coming: "Later." },
    {
      id: "learning",
      label: "Learning",
      sections: [{ id: "learnings", label: "Learnings", flows: ["learning"] }],
    },
  ],
  meters: [{ flow: "change", step: "spec", maxWords: 500 }],
};

const json = (value: unknown) => JSON.stringify(value);
const problemsOf = (value: unknown) => {
  const read = readNavigation(typeof value === "string" ? value : json(value));
  return isNavigation(read) ? [] : read.problems;
};

test("a valid file reads whole, and matches a workspace with every name it uses", () => {
  const read = readNavigation(json(valid));
  expect(isNavigation(read)).toBe(true);
  if (!isNavigation(read)) return;
  expect(read.stages.map((s) => s.id)).toEqual([
    "ideation",
    "upstream",
    "downstream",
    "learning",
  ]);
  expect(read.stages[2]?.coming).toBe("Later.");
  expect(read.title).toEqual({ flow: "idea", step: "register", field: null });
  expect(namedFlows(read)).toEqual([
    "idea",
    "bet",
    "change",
    "learning",
    "fix",
  ]);
  expect(stageOfFlow(read, "fix")?.id).toBe("upstream");
  expect(stageOfFlow(read, "nothing")).toBeNull();
  const resolved = resolveNavigation(json(valid), cycleFlows);
  expect(resolved.mode).toBe("cycle");
});

test("text that is not JSON is a problem, not a crash", () => {
  const problems = problemsOf("{ not json");
  expect(problems).toHaveLength(1);
  expect(problems[0]).toStartWith("navigation: not valid JSON");
  expect(resolveNavigation("{ not json", cycleFlows).mode).toBe("generic");
  expect(problemsOf("[]")).toEqual(["navigation: an object is required"]);
});

test("each shape problem is named with where it is", () => {
  expect(problemsOf({ ...valid, version: 2 })).toEqual([
    "navigation.version: must be 1",
  ]);
  expect(problemsOf({ ...valid, journey: [] })).toEqual([
    "navigation.journey: at least one flow is required",
  ]);
  expect(problemsOf({ ...valid, stages: [] })).toEqual([
    "navigation.stages: at least one stage is required",
  ]);
  expect(problemsOf({ ...valid, stages: "x" })).toContain(
    "navigation.stages: a list is required",
  );
  expect(problemsOf({ ...valid, colour: "red" })).toEqual([
    "navigation.colour: not a key of the navigation file",
  ]);
  expect(
    problemsOf({ ...valid, primaryAction: { label: " ", flow: "idea" } }),
  ).toEqual(["navigation.primaryAction.label: a non-empty text is required"]);
  expect(
    problemsOf({
      ...valid,
      meters: [{ flow: "change", step: "spec", maxWords: 1.5 }],
    }),
  ).toEqual(["navigation.meters[0].maxWords: a positive integer is required"]);
  expect(
    problemsOf({
      ...valid,
      title: { flow: "idea", step: "register", field: 3 },
    }),
  ).toEqual(["navigation.title.field: a non-empty text is required"]);
});

test("ids must be lowercase with dashes and unique, journey flows and board pairs once", () => {
  const stages = valid.stages;
  expect(
    problemsOf({
      ...valid,
      stages: [{ ...stages[0], id: "Idea Tion" }, ...stages.slice(1)],
    }),
  ).toEqual([
    'navigation.stages: "Idea Tion" must be lowercase letters, digits and dashes',
  ]);
  expect(
    problemsOf({
      ...valid,
      stages: [
        {
          ...stages[0],
          sections: [
            { id: "a/b", label: "A", flows: ["idea"] },
            { id: "x", label: "X", flows: ["idea"] },
            { id: "x", label: "Y", flows: ["idea"] },
          ],
        },
        ...stages.slice(1),
      ],
    }),
  ).toEqual([
    'navigation.stages[0].sections: "a/b" must be lowercase letters, digits and dashes',
    'navigation.stages[0].sections: "x" is used more than once',
  ]);
  expect(problemsOf({ ...valid, journey: ["idea", "bet", "idea"] })).toEqual([
    'navigation.journey: "idea" is used more than once',
  ]);
  expect(
    problemsOf({
      ...valid,
      stages: [
        {
          ...stages[0],
          board: [
            { flow: "idea", step: "register" },
            { flow: "idea", step: "register" },
          ],
        },
        ...stages.slice(1),
      ],
    }),
  ).toEqual([
    'navigation.stages[0].board: "idea.register" is used more than once',
  ]);
});

test("a flow belongs to one stage, and a coming stage holds nothing else", () => {
  expect(
    problemsOf({
      ...valid,
      stages: [
        ...valid.stages,
        {
          id: "extra",
          label: "Extra",
          sections: [{ id: "e", label: "E", flows: ["bet"] }],
        },
      ],
    }),
  ).toEqual([
    'navigation.stages: the flow "bet" is named by the stages "upstream" and "extra"; a flow belongs to one stage',
  ]);
  expect(
    problemsOf({
      ...valid,
      stages: [
        ...valid.stages.slice(0, 2),
        {
          id: "downstream",
          label: "Downstream",
          coming: "Later.",
          board: [],
        },
        valid.stages[3],
      ],
    }),
  ).toEqual([
    "navigation.stages[2]: a coming stage has no sections, board or start buttons",
  ]);
  expect(
    problemsOf({
      ...valid,
      stages: [
        { ...valid.stages[0], sections: [{ id: "i", label: "I", flows: [] }] },
        ...valid.stages.slice(1),
      ],
    }),
  ).toEqual([
    "navigation.stages[0].sections[0].flows: at least one flow is required",
  ]);
});

test("a workspace whose flows do not match falls back, naming each name it lacks", () => {
  const resolved = resolveNavigation(json(valid), exampleFlows);
  expect(resolved).toEqual({
    mode: "generic",
    problems: [
      'the workspace has no valid flow "bet" (Studio refused broken.yaml)',
      'the workspace has no valid flow "learning" (Studio refused broken.yaml)',
      'the workspace has no valid flow "fix" (Studio refused broken.yaml)',
      'the flow "idea" has no step "register"',
      'the flow "idea" has no step "frame"',
    ],
  });
});

test("a missing step or title field, or a refused flow, falls back", () => {
  const noFrame = {
    ...cycleFlows,
    flows: cycleFlows.flows.map((f) =>
      f.id === "idea" ? { ...f, steps: f.steps.slice(0, 1) } : f,
    ),
  };
  expect(resolveNavigation(json(valid), noFrame)).toEqual({
    mode: "generic",
    problems: ['the flow "idea" has no step "frame"'],
  });
  expect(
    resolveNavigation(
      json({ ...valid, title: { flow: "idea", step: "register", field: "x" } }),
      cycleFlows,
    ),
  ).toEqual({
    mode: "generic",
    problems: ['the step "idea.register" declares no field "x"'],
  });
  expect(
    resolveNavigation(
      json({
        ...valid,
        title: { flow: "idea", step: "register", field: "pitch" },
      }),
      cycleFlows,
    ).mode,
  ).toBe("cycle");
  const refused = {
    flows: cycleFlows.flows.filter((f) => f.id !== "fix"),
    refused: [{ file: "fix.yaml", problems: ["steps: required"] }],
  };
  expect(resolveNavigation(json(valid), refused)).toEqual({
    mode: "generic",
    problems: [
      'the workspace has no valid flow "fix" (Studio refused fix.yaml)',
    ],
  });
});
