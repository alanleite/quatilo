// Recorded answers of the Studio API, shaped like the example idea flow, for
// the domain's tests and the page's render tests. Data only: the app's code
// knows none of these names.
import type {
  Artifact,
  ArtifactEvent,
  Field,
  Flows,
  ReopenOption,
  Step,
} from "../domain/api.ts";

export const artifactId = "3f2a1c9e-0000-4000-8000-000000000001";
export const flowRunId = "7b1d0e44-0000-4000-8000-000000000002";

export const ideaArtifact: Artifact = {
  id: artifactId,
  createdBy: "ana",
  createdAt: "2026-12-08T14:00:00.000Z",
  flows: [{ id: "idea", name: "Idea", finished: false }],
  startable: ["change", "idea"].map((id) => ({
    id,
    name: id === "idea" ? "Idea" : "Change",
    canStart: false,
    reason: {
      code: "flow-run-going",
      message: "the artifact already has a flow run going",
    },
  })),
  flowRuns: [
    {
      id: flowRunId,
      ordinal: 1,
      flow: { id: "idea", name: "Idea", version: 1 },
      state: "running",
      startedBy: "ana",
      startedAt: "2026-12-08T14:00:00.000Z",
      finishedAt: null,
      steps: [
        {
          id: "describe",
          name: "Describe the idea",
          state: "finished",
          version: 1,
        },
        { id: "shape", name: "Shape the idea", state: "open", version: 2 },
      ],
    },
  ],
};

/** The idea artifact once its flow run finished: `change` can start, `idea` ran. */
export const finishedIdeaArtifact: Artifact = {
  ...ideaArtifact,
  id: "9e9e9e9e-0000-4000-8000-000000000009",
  flows: [{ id: "idea", name: "Idea", finished: true }],
  startable: [
    { id: "change", name: "Change", canStart: true },
    {
      id: "idea",
      name: "Idea",
      canStart: false,
      reason: {
        code: "flow-already-ran",
        message: "the flow idea already ran on this artifact",
      },
    },
  ],
  flowRuns: ideaArtifact.flowRuns.map((r) => ({
    ...r,
    state: "finished" as const,
    finishedAt: "2026-12-08T15:00:00.000Z",
    steps: r.steps.map((s) => ({ ...s, state: "finished" as const })),
  })),
};

/** An artifact where only another flow finished: `change` waits for `idea`. */
export const otherArtifact: Artifact = {
  id: "5c5c5c5c-0000-4000-8000-000000000005",
  createdBy: "bea",
  createdAt: "2026-12-08T13:00:00.000Z",
  flows: [{ id: "note", name: "Note", finished: true }],
  startable: [
    {
      id: "change",
      name: "Change",
      canStart: false,
      reason: {
        code: "requirements-unmet",
        message:
          "the flow change requires idea to finish on this artifact first",
        missing: ["idea"],
      },
    },
    { id: "idea", name: "Idea", canStart: true },
  ],
  flowRuns: [],
};

const problem: Field = {
  name: "problem",
  component: "textarea",
  props: { label: "Problem" },
  readOnly: true,
  required: true,
  value: "Customers drop out at the payment step.",
};

const audience: Field = {
  name: "audience",
  component: "textarea",
  props: { label: "Audience" },
  readOnly: true,
  required: true,
  value: "Buyers with carts above 600.",
};

const question = (input: string | null): Field => ({
  name: "which-partner",
  component: "text",
  props: { label: "Which partner did you talk to?" },
  readOnly: false,
  required: true,
  input,
});

const estimate = (input: number | null): Field => ({
  name: "estimate",
  component: "number",
  props: { label: "Installments" },
  readOnly: false,
  required: false,
  input,
});

/** An unknown component, as a company's catalog may add. */
const rating: Field = {
  name: "confidence",
  component: "rating",
  props: { label: "Confidence", max: 5 },
  readOnly: true,
  required: false,
  value: { stars: 4 },
};

/** The shape step open on version 2, with AI's fields, two added inputs, a comment and reactions. */
export const openStep = (
  options: {
    which?: string | null;
    estimate?: number | null;
    /** Leaves out ana's approval when false. */
    anaReacted?: boolean;
  } = {},
): Step => ({
  artifact: artifactId,
  flowRun: flowRunId,
  step: {
    id: "shape",
    name: "Shape the idea",
    state: "open",
    fields: ["problem", "audience"],
    skills: { start: "shape-idea", revision: "reshape-idea" },
  },
  current: {
    number: 2,
    ran: {
      model: "opencode-go/claude-haiku-5-5",
      thinking: "low",
      fallback: "usage-limit",
    },
    fields: [
      problem,
      question(options.which ?? null),
      audience,
      estimate(options.estimate ?? null),
      rating,
    ],
    files: [{ path: "fields.json", size: 812 }],
    comments: [
      {
        id: "c1",
        field: "problem",
        person: "bea",
        text: "Is this web only?",
        at: "2026-12-08T14:10:00.000Z",
      },
    ],
    reactions: [
      {
        person: "bea",
        reaction: "request-revision",
        roles: ["engineering"],
        counts: true,
        at: "2026-12-08T14:12:00.000Z",
      },
      ...(options.anaReacted === false
        ? []
        : [
            {
              person: "ana",
              reaction: "approve" as const,
              roles: ["product"],
              counts: true,
              at: "2026-12-08T14:13:00.000Z",
              snapshot: { "which-partner": "Two, no contract yet" },
            },
          ]),
    ],
  },
  round: null,
  rule: {
    minPeople: 2,
    roles: ["product", "engineering"],
    counted: ["bea", "ana"],
    missingRoles: [],
    met: false,
  },
  history: [
    {
      number: 1,
      ran: {
        model: "openrouter/anthropic/claude-haiku-5.5",
        thinking: "low",
        fallback: null,
      },
      fields: [problem, audience, question(null)],
      files: [
        { path: "fields.json", size: 640 },
        { path: "idea.md", size: 120 },
      ],
      inputs: [
        { person: "ana", field: "which-partner", value: "None yet" },
        { person: "bea", field: "which-partner", value: "Ask finance" },
      ],
      comments: [
        {
          id: "c0",
          field: "audience",
          person: "ana",
          text: "Only above 600.",
          at: "2026-12-08T14:05:00.000Z",
        },
      ],
      reactions: [
        {
          person: "ana",
          reaction: "request-revision",
          roles: ["product"],
          counts: true,
          at: "2026-12-08T14:06:00.000Z",
          snapshot: { "which-partner": "None yet" },
        },
      ],
    },
  ],
  content: null,
  actions: ["save-input", "comment", "request-revision"],
});

export const readOnlyOpenStep = (step: Step = openStep()): Step => ({
  ...step,
  current: step.current && {
    ...step.current,
    fields: step.current.fields.filter((f) => f.readOnly),
  },
  actions: ["comment", "approve", "request-revision"],
});

/**
 * The same step where ana, holding product and engineering, alone requested a
 * revision: she counts once, so the rule of two people waits for one more
 * (specs/011-reaction-feedback).
 */
export const pendingRevisionStep = (): Step => {
  const step = openStep({ which: "Two" });
  return {
    ...step,
    current: step.current && {
      ...step.current,
      reactions: [
        {
          person: "ana",
          reaction: "request-revision",
          roles: ["product", "engineering"],
          counts: true,
          at: "2026-12-08T14:13:00.000Z",
          snapshot: { "which-partner": "Two" },
        },
      ],
    },
    rule: { ...step.rule, counted: ["ana"], missingRoles: [] },
  };
};

/** The same step where only a person without a required role reacted: ana, holding none. */
export const uncountedStep = (): Step => {
  const step = openStep({ which: "Two" });
  return {
    ...step,
    current: step.current && {
      ...step.current,
      reactions: [
        {
          person: "ana",
          reaction: "approve",
          roles: [],
          counts: false,
          at: "2026-12-08T14:13:00.000Z",
          snapshot: { "which-partner": "Two" },
        },
      ],
    },
    rule: {
      ...step.rule,
      counted: [],
      missingRoles: ["product", "engineering"],
    },
  };
};

/** The same step while a round writes version 3. */
export const writingStep = (): Step => ({
  ...openStep(),
  step: { ...openStep().step, state: "writing" },
  round: {
    state: "writing",
    attempts: 1,
    startedAt: "2026-12-08T12:00:00.000Z",
    attempt: 2,
    attemptLimit: 3,
    runner: "runner-b",
  },
  actions: [],
});

/** The same step after its round failed. */
export const failedStep = (): Step => ({
  ...openStep(),
  step: { ...openStep().step, state: "failed" },
  round: {
    state: "failed",
    attempts: 3,
    problems: ["fields.json: the field problem has no value"],
    startedAt: "2026-12-08T12:00:00.000Z",
    attempt: 3,
    attemptLimit: 3,
    runner: "runner-b",
  },
  actions: ["retry"],
});

/** The first step, finished by ana. */
export const finishedStep = (): Step => ({
  artifact: artifactId,
  flowRun: flowRunId,
  step: {
    id: "describe",
    name: "Describe the idea",
    state: "finished",
    fields: ["idea"],
    skills: {},
  },
  current: null,
  round: null,
  rule: {
    minPeople: 1,
    roles: [],
    counted: ["ana"],
    missingRoles: [],
    met: true,
  },
  history: [
    {
      number: 1,
      ran: null,
      fields: [
        {
          name: "idea",
          component: "textarea",
          props: { label: "What is the idea?" },
          readOnly: false,
          required: true,
        },
      ],
      files: [],
      inputs: [{ person: "ana", field: "idea", value: "Installments by Pix" }],
      comments: [
        {
          id: "c9",
          field: "idea",
          person: "bea",
          text: "Clear enough to shape.",
          at: "2026-12-08T14:00:30.000Z",
        },
      ],
      reactions: [
        {
          person: "ana",
          reaction: "approve",
          roles: ["product"],
          counts: true,
          at: "2026-12-08T14:01:00.000Z",
          snapshot: { idea: "Installments by Pix" },
        },
      ],
    },
  ],
  content: {
    number: 1,
    fields: [
      {
        name: "idea",
        component: "textarea",
        props: { label: "What is the idea?" },
        readOnly: false,
        required: true,
      },
    ],
    files: [],
    approvals: [
      {
        person: "ana",
        roles: ["product"],
        counts: true,
        snapshot: { idea: "Installments by Pix" },
      },
    ],
  },
  actions: [],
});

/**
 * The artifact after bea reopened Shape the idea (specs/110-reopen-step):
 * flow run 1 is superseded, flow run 2 started again from that step, with
 * Describe the idea carried over and reopenable.
 */
export const reopenedArtifactId = "4d4d4d4d-0000-4000-8000-000000000004";
export const supersededRunId = "7b1d0e44-0000-4000-8000-000000000011";
export const reopenedRunId = "7b1d0e44-0000-4000-8000-000000000012";
export const reopenReason =
  "The partner changed: we talk to two banks now.\nCheck the installment limits again.";

export const reopenedArtifact: Artifact = {
  ...ideaArtifact,
  id: reopenedArtifactId,
  title: "Installments by Pix",
  flowRuns: [
    {
      id: supersededRunId,
      ordinal: 1,
      flow: { id: "idea", name: "Idea", version: 1 },
      state: "superseded",
      startedBy: "ana",
      startedAt: "2026-12-08T14:00:00.000Z",
      finishedAt: "2026-12-08T15:00:00.000Z",
      reopened: null,
      supersededBy: reopenedRunId,
      steps: [
        {
          id: "describe",
          name: "Describe the idea",
          state: "finished",
          version: 1,
        },
        {
          id: "shape",
          name: "Shape the idea",
          state: "finished",
          version: 2,
        },
      ],
    },
    {
      id: reopenedRunId,
      ordinal: 2,
      flow: { id: "idea", name: "Idea", version: 1 },
      state: "running",
      startedBy: "bea",
      startedAt: "2026-12-09T10:00:00.000Z",
      finishedAt: null,
      reopened: {
        flowRun: supersededRunId,
        step: "shape",
        reason: reopenReason,
        by: "bea",
        at: "2026-12-09T10:00:00.000Z",
      },
      supersededBy: null,
      steps: [
        {
          id: "describe",
          name: "Describe the idea",
          state: "finished",
          version: 1,
          reopen: { canReopen: true },
        },
        { id: "shape", name: "Shape the idea", state: "open", version: 3 },
      ],
    },
  ],
};

/** Why a finished step cannot be reopened, as Studio words it. */
export const reopenRefusals = {
  "artifact-frozen": {
    canReopen: false,
    reason: {
      code: "artifact-frozen",
      message:
        "a pull request of the artifact merged, so the artifact is frozen; a further change is a new artifact",
    },
  },
  "execution-run-going": {
    canReopen: false,
    reason: {
      code: "execution-run-going",
      message: "an execution run of the artifact is still going",
    },
  },
  "role-required": {
    canReopen: false,
    reason: {
      code: "role-required",
      message:
        "ana holds none of the roles the flow idea names under reopen: engineering",
    },
  },
} as const satisfies Readonly<Record<string, ReopenOption>>;

/** The finished first step of the newest run, which the caller may reopen, or why not. */
export const reopenableStep = (
  reopen: ReopenOption = { canReopen: true },
): Step => ({
  ...finishedStep(),
  artifact: reopenedArtifactId,
  flowRun: reopenedRunId,
  actions: reopen.canReopen ? ["reopen"] : [],
  reopen,
});

/** The same step in the superseded run: no `reopen` and no action. */
export const supersededStep = (): Step => ({
  ...finishedStep(),
  artifact: reopenedArtifactId,
  flowRun: supersededRunId,
  actions: [],
});

/** The activity a reopening records: who reopened, the approvals lost, the new run, and the closed pull request. */
export const reopenEvents: readonly ArtifactEvent[] = [
  {
    position: "40",
    type: "step.reopened",
    time: "2026-12-09T10:00:00.000Z",
    artifact: reopenedArtifactId,
    flowRun: supersededRunId,
    person: "bea",
    step: "shape",
    number: 2,
    newFlowRun: reopenedRunId,
  },
  {
    position: "41",
    type: "version.approval-lost",
    time: "2026-12-09T10:00:00.000Z",
    artifact: reopenedArtifactId,
    flowRun: supersededRunId,
    step: "shape",
    number: 2,
    reopenedStep: "shape",
    approvals: [
      { person: "ana", roles: ["product"] },
      { person: "bea", roles: ["engineering"] },
    ],
  },
  {
    position: "42",
    type: "flow-run.started",
    time: "2026-12-09T10:00:00.000Z",
    artifact: reopenedArtifactId,
    flowRun: reopenedRunId,
    person: "bea",
    flow: { id: "idea", name: "Idea", version: 1 },
  },
  {
    position: "43",
    type: "pull-request.closed",
    time: "2026-12-09T10:00:05.000Z",
    artifact: reopenedArtifactId,
    executionRun: "e1e1e1e1-0000-4000-8000-000000000013",
    service: "api",
    repository: "acme/api",
    number: 12,
    url: "https://github.com/acme/api/pull/12",
    branchDeleted: true,
  },
  {
    position: "44",
    type: "version.approved",
    time: "2026-12-09T11:00:00.000Z",
    artifact: reopenedArtifactId,
    flowRun: reopenedRunId,
    person: "ana",
    step: "shape",
    number: 3,
  },
];

/** A step that waits for the previous one. */
export const waitingStep = (): Step => ({
  ...openStep(),
  step: { ...openStep().step, state: "waiting" },
  current: null,
  history: [],
  rule: { ...openStep().rule, counted: [] },
  actions: [],
});

/** A form step with a required input and no revision skill. */
export const formStep = (input: string | null): Step => ({
  ...finishedStep(),
  step: { ...finishedStep().step, state: "open" },
  current: {
    number: 1,
    ran: null,
    fields: [
      {
        name: "idea",
        component: "textarea",
        props: { label: "What is the idea?", placeholder: "A few lines" },
        readOnly: false,
        required: true,
        input,
      },
    ],
    files: [],
    comments: [],
    reactions: [],
  },
  rule: { minPeople: 1, roles: [], counted: [], missingRoles: [], met: false },
  history: [],
  content: null,
  actions:
    input === null
      ? ["save-input", "comment"]
      : ["save-input", "comment", "approve"],
});

export const flows: Flows = {
  flows: [
    {
      id: "idea",
      name: "Idea",
      version: 1,
      requires: [],
      steps: [
        {
          id: "describe",
          name: "Describe the idea",
          skills: {},
          fields: [],
          rule: { minPeople: 1, roles: [] },
        },
      ],
    },
    {
      id: "change",
      name: "Change",
      version: 1,
      requires: ["idea"],
      steps: [
        {
          id: "spec",
          name: "Specify the change",
          skills: { start: "write-spec" },
          fields: [],
          rule: { minPeople: 2, roles: ["product", "engineering"] },
        },
      ],
    },
  ],
  refused: [{ file: "broken.yaml", problems: ["steps: required"] }],
};

/** Components the page's map holds. */
export const knownComponents = ["text", "textarea", "number"] as const;
