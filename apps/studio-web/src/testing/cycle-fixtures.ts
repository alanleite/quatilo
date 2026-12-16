// Recorded answers of the Studio API for a workspace with the cycle's flow
// ids, for the cycle's domain tests and render tests. Data only: the app's
// code knows none of these names; the navigation file does.
import type {
  Artifact,
  Field,
  Flow,
  FlowRun,
  Flows,
  StartOption,
  Step,
  StepState,
} from "../domain/api.ts";

const rule = (minPeople: number, roles: readonly string[] = []) => ({
  minPeople,
  roles,
});

const field = (
  name: string,
  label: string,
  readOnly: boolean,
): Flow["steps"][number]["fields"][number] => ({
  name,
  component: "textarea",
  props: { label },
  readOnly,
  required: true,
});

export const cycleFlows: Flows = {
  flows: [
    {
      id: "idea",
      name: "Idea",
      version: 1,
      requires: [],
      steps: [
        {
          id: "register",
          name: "Register the idea",
          skills: {},
          fields: [field("pitch", "What is the idea?", false)],
          rule: rule(1),
        },
        {
          id: "frame",
          name: "Frame the bet",
          skills: { start: "frame-bet", revision: "reframe-bet" },
          fields: [field("hypothesis", "Hypothesis", true)],
          rule: rule(1, ["product"]),
        },
      ],
    },
    {
      id: "bet",
      name: "Bet",
      version: 1,
      requires: ["idea"],
      steps: [
        {
          id: "evidence",
          name: "Test the riskiest assumption",
          skills: { start: "plan-evidence", revision: "revise-evidence" },
          fields: [field("test", "Cheapest test", true)],
          rule: rule(2, ["product", "engineering"]),
        },
        {
          id: "decision",
          name: "Decide",
          skills: { start: "consolidate", revision: "reconsolidate" },
          fields: [field("decision", "Decision", true)],
          rule: rule(2, ["product", "engineering"]),
        },
      ],
    },
    {
      id: "change",
      name: "Change",
      version: 1,
      requires: ["bet"],
      steps: [
        {
          id: "spec",
          name: "Thin spec",
          skills: { start: "write-spec", revision: "revise-spec" },
          fields: [field("problem", "Problem", true)],
          rule: rule(2, ["product", "engineering"]),
        },
        {
          id: "plan",
          name: "Plan",
          skills: { start: "write-plan", revision: "revise-plan" },
          fields: [field("approach", "Approach", true)],
          rule: rule(1, ["engineering"]),
        },
      ],
    },
    {
      id: "learning",
      name: "Learning",
      version: 1,
      requires: ["change"],
      steps: [
        {
          id: "read",
          name: "Read the result",
          skills: { start: "read-result", revision: "reread-result" },
          fields: [field("reading", "Reading", true)],
          rule: rule(2, ["product", "engineering"]),
        },
      ],
    },
    {
      id: "fix",
      name: "Fix",
      version: 1,
      requires: [],
      steps: [
        {
          id: "describe",
          name: "Describe the fix",
          skills: { start: "describe-fix", revision: "redescribe-fix" },
          fields: [field("problem", "Problem", true)],
          rule: rule(1, ["engineering"]),
        },
        {
          id: "plan",
          name: "Plan the fix",
          skills: { start: "plan-fix", revision: "replan-fix" },
          fields: [field("approach", "Approach", true)],
          rule: rule(1, ["engineering"]),
        },
      ],
    },
  ],
  refused: [],
};

const flowOf = (id: string): Flow => {
  const flow = cycleFlows.flows.find((f) => f.id === id);
  if (flow === undefined) throw new Error(`no fixture flow ${id}`);
  return flow;
};

/** A flow run of `flow`, finished, or running at `at` with that step's state. */
export function run(
  id: string,
  ordinal: number,
  flow: string,
  at: Readonly<{ step: string; state: StepState; version?: number }> | null,
): FlowRun {
  const f = flowOf(flow);
  const index =
    at === null ? f.steps.length : f.steps.findIndex((s) => s.id === at.step);
  return {
    id,
    ordinal,
    flow: { id: f.id, name: f.name, version: 1 },
    state: at === null ? "finished" : "running",
    startedBy: "ana",
    startedAt: `2026-12-0${ordinal}T10:00:00.000Z`,
    finishedAt: at === null ? `2026-12-0${ordinal}T12:00:00.000Z` : null,
    steps: f.steps.map((s, i) => ({
      id: s.id,
      name: s.name,
      state: i < index ? "finished" : i === index && at ? at.state : "waiting",
      version: i < index ? 1 : i === index && at ? (at.version ?? 1) : null,
    })),
  };
}

/** Every flow of the cycle on an artifact: whether it can start there and why not. */
export function startable(
  ran: readonly string[],
  finished: readonly string[],
  going: boolean,
): readonly StartOption[] {
  return cycleFlows.flows.map((f) => {
    const base = { id: f.id, name: f.name };
    if (ran.includes(f.id))
      return {
        ...base,
        canStart: false,
        reason: {
          code: "flow-already-ran",
          message: `the flow ${f.id} already ran on this artifact`,
        },
      };
    if (going)
      return {
        ...base,
        canStart: false,
        reason: {
          code: "flow-run-going",
          message: "the artifact already has a flow run going",
        },
      };
    const missing = f.requires.filter((r) => !finished.includes(r));
    return missing.length > 0
      ? {
          ...base,
          canStart: false,
          reason: {
            code: "requirements-unmet",
            message: `the flow ${f.id} requires ${missing.join(", ")} to finish on this artifact first`,
            missing,
          },
        }
      : { ...base, canStart: true };
  });
}

function artifact(
  n: number,
  createdBy: string,
  runs: readonly FlowRun[],
): Artifact {
  const finished = runs
    .filter((r) => r.state === "finished")
    .map((r) => r.flow.id);
  return {
    id: `a${n}000000-0000-4000-8000-00000000000${n}`,
    createdBy,
    createdAt: `2026-12-0${n}T09:00:00.000Z`,
    flows: [...new Map(runs.map((r) => [r.flow.id, r.flow.name]))].map(
      ([id, name]) => ({
        id,
        name,
        finished: runs.some((r) => r.flow.id === id && r.state === "finished"),
      }),
    ),
    flowRuns: runs,
    startable: startable(
      runs.map((r) => r.flow.id),
      finished,
      runs.some((r) => r.state === "running"),
    ),
  };
}

/** An idea being registered. */
export const registering = artifact(1, "ana", [
  run("r1", 1, "idea", { step: "register", state: "open" }),
]);

/** An idea that finished: a bet can start. */
export const framed = artifact(2, "bea", [run("r2", 1, "idea", null)]);

/** A bet at its decision, open. */
export const deciding = artifact(3, "ana", [
  run("r3a", 1, "idea", null),
  run("r3b", 2, "bet", { step: "decision", state: "open", version: 2 }),
]);

/** A change whose spec AI is writing. */
export const specifying = artifact(4, "caio", [
  run("r4a", 1, "idea", null),
  run("r4b", 2, "bet", null),
  run("r4c", 3, "change", { step: "spec", state: "writing", version: 1 }),
]);

/** A fix being described, outside the journey. */
export const fixing = artifact(5, "caio", [
  run("r5", 1, "fix", { step: "describe", state: "open" }),
]);

/**
 * A bet whose decision bea reopened (specs/110-reopen-step): bet's first run
 * is superseded and its second is at the decision again.
 */
export const reopenedBet = artifact(7, "ana", [
  run("r7a", 1, "idea", null),
  { ...run("r7b", 2, "bet", null), state: "superseded", supersededBy: "r7c" },
  {
    ...run("r7c", 3, "bet", { step: "decision", state: "open", version: 3 }),
    startedBy: "bea",
    reopened: {
      flowRun: "r7b",
      step: "decision",
      reason: "The numbers changed after the pilot.",
      by: "bea",
      at: "2026-12-07T11:00:00.000Z",
    },
  },
]);

/** A closed journey: learning finished. */
export const closed = artifact(6, "ana", [
  run("r6a", 1, "idea", null),
  run("r6b", 2, "bet", null),
  run("r6c", 3, "change", null),
  run("r6d", 4, "learning", null),
]);

/** An artifact with no flow run. */
export const empty = artifact(7, "bea", []);

export const cycleArtifacts: readonly Artifact[] = [
  registering,
  framed,
  deciding,
  specifying,
  fixing,
  closed,
  empty,
];

const textField = (
  name: string,
  label: string,
  value: string,
  readOnly = true,
): Field => ({
  name,
  component: "textarea",
  props: { label },
  readOnly,
  required: true,
  ...(readOnly ? { value } : { input: value }),
});

/** The finished register step of an idea, whose approver wrote the pitch. */
export const registerStep = (pitch: string): Step => ({
  artifact: framed.id,
  flowRun: "r2",
  step: {
    id: "register",
    name: "Register the idea",
    state: "finished",
    fields: ["pitch"],
    skills: {},
  },
  current: null,
  round: null,
  rule: {
    minPeople: 1,
    roles: [],
    counted: ["bea"],
    missingRoles: [],
    met: true,
  },
  history: [
    {
      number: 1,
      ran: null,
      fields: [],
      files: [],
      inputs: [{ person: "bea", field: "pitch", value: pitch }],
      comments: [],
      reactions: [],
    },
  ],
  content: {
    number: 1,
    approvals: [
      { person: "bea", roles: [], counts: true, snapshot: { pitch } },
    ],
  },
  actions: [],
});

/** The open decision step of a bet: product approved, engineering missing. */
export const decisionStep = (me: string | null): Step => ({
  artifact: deciding.id,
  flowRun: "r3b",
  step: {
    id: "decision",
    name: "Decide",
    state: "open",
    fields: ["decision"],
    skills: { start: "consolidate", revision: "reconsolidate" },
  },
  current: {
    number: 2,
    ran: null,
    fields: [
      textField("decision", "Decision", "Build it with a reduced scope."),
    ],
    files: [{ path: "fields.json", size: 300 }],
    comments: [],
    reactions:
      me === null
        ? []
        : [
            {
              person: me,
              reaction: "approve",
              roles: ["product"],
              counts: true,
              at: "2026-12-08T11:00:00.000Z",
              snapshot: {},
            },
          ],
  },
  round: null,
  rule: {
    minPeople: 2,
    roles: ["product", "engineering"],
    counted: me === null ? [] : [me],
    missingRoles: me === null ? ["product", "engineering"] : ["engineering"],
    met: false,
  },
  history: [],
  content: null,
  actions: ["comment", "approve", "request-revision"],
});

/** A spec with `words` words over three read-only fields. */
export const specStep = (words: number): Step => {
  const word = (n: number) => Array.from({ length: n }, () => "word").join(" ");
  const third = Math.floor(words / 3);
  return {
    artifact: specifying.id,
    flowRun: "r4c",
    step: {
      id: "spec",
      name: "Thin spec",
      state: "open",
      fields: ["problem", "metric", "non-goals"],
      skills: { start: "write-spec", revision: "revise-spec" },
    },
    current: {
      number: 1,
      ran: null,
      fields: [
        textField("problem", "Problem", word(third)),
        textField("metric", "Primary metric", word(third)),
        textField("non-goals", "Non-goals", word(words - 2 * third)),
        textField("notes", "Your notes", "", false),
      ],
      files: [],
      comments: [],
      reactions: [],
    },
    round: null,
    rule: {
      minPeople: 2,
      roles: ["product", "engineering"],
      counted: [],
      missingRoles: ["product", "engineering"],
      met: false,
    },
    history: [],
    content: null,
    actions: ["save-input", "comment", "approve", "request-revision"],
  };
};

/** A navigation file for the cycle's ids, as the shipped one names them. */
export const cycleNavigationSource = JSON.stringify({
  version: 1,
  primaryAction: { label: "New idea", flow: "idea" },
  title: { flow: "idea", step: "register" },
  journey: ["idea", "bet", "change", "learning"],
  stages: [
    {
      id: "ideation",
      label: "Ideation",
      intro: "Ideas, then bets.",
      sections: [{ id: "ideas", label: "Ideas", flows: ["idea"] }],
      board: [
        { flow: "idea", step: "register" },
        { flow: "idea", step: "frame" },
      ],
    },
    {
      id: "upstream",
      label: "Upstream",
      sections: [
        { id: "bets", label: "Evidence and decision", flows: ["bet"] },
        { id: "changes", label: "Specs and plans", flows: ["change"] },
        { id: "fixes", label: "Fixes", flows: ["fix"] },
      ],
      board: [
        { flow: "bet", step: "evidence" },
        { flow: "bet", step: "decision" },
        { flow: "change", step: "spec" },
        { flow: "change", step: "plan" },
      ],
      start: [
        { label: "New fix", flow: "fix" },
        { label: "New change", flow: "change" },
      ],
    },
    {
      id: "downstream",
      label: "Downstream",
      coming: "Execution and production come with the Orchestrator.",
    },
    {
      id: "learning",
      label: "Learning",
      sections: [{ id: "learnings", label: "Learnings", flows: ["learning"] }],
      board: [{ flow: "learning", step: "read" }],
    },
  ],
  meters: [{ flow: "change", step: "spec", maxWords: 500 }],
});
