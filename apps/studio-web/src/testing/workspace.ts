// The workspace the StudioApi contract suite runs on, for the fake and for a
// real Studio: form steps only, so no round and no model call. JSON is YAML,
// so an integration test writes these objects as the workspace's files.

export const password = "a-long-password";

export const catalogFile = {
  components: {
    text: {
      description: "One line of text.",
      value: "value",
      props: {
        label: { type: "string", required: true },
        placeholder: { type: "string" },
        value: { type: "string" },
      },
    },
    textarea: {
      description: "Several lines of free text.",
      value: "value",
      props: {
        label: { type: "string", required: true },
        placeholder: { type: "string" },
        maxLength: { type: "integer" },
        value: { type: "string" },
      },
    },
    number: {
      description: "A number.",
      value: "value",
      props: {
        label: { type: "string", required: true },
        value: { type: "number" },
      },
    },
  },
} as const;

export const optionsFile = {
  version: 1,
  session: { contextLimit: 200000, timeoutSeconds: 900 },
} as const;

export const modelsFile = {
  version: 1,
  default: { model: "provider/model" },
  fallback: { model: "provider/other-model" },
} as const;

export const opencodeFile = { provider: { provider: {} } } as const;

/** Two form steps, each finished by one person. */
export const formFlow = {
  version: 1,
  id: "form",
  name: "Form",
  steps: [
    {
      id: "ask",
      name: "Ask",
      skills: { revision: "revise-ask" },
      fields: [
        {
          name: "topic",
          component: "textarea",
          props: { label: "Topic" },
          required: true,
        },
        { name: "count", component: "number", props: { label: "Count" } },
      ],
      rule: { minPeople: 1 },
    },
    {
      id: "confirm",
      name: "Confirm",
      skills: { revision: "revise-confirm" },
      fields: [
        {
          name: "note",
          component: "text",
          props: { label: "Note" },
          readOnly: true,
        },
      ],
      rule: { minPeople: 1 },
    },
  ],
} as const;

/** One step that a product person and an engineer approve. */
export const pairFlow = {
  version: 1,
  id: "pair",
  name: "Pair",
  steps: [
    {
      id: "agree",
      name: "Agree",
      skills: { revision: "revise-agree" },
      fields: [
        {
          name: "remark",
          component: "text",
          props: { label: "Remark" },
          readOnly: true,
        },
      ],
      rule: { minPeople: 2, roles: ["product", "engineering"] },
    },
  ],
} as const;

export const pairInputFlow = {
  ...pairFlow,
  id: "pair-input",
  name: "Pair input",
  steps: pairFlow.steps.map((step) => ({
    ...step,
    fields: step.fields.map(({ readOnly: _readOnly, ...field }) => field),
  })),
};

/**
 * Two skill-free form steps, each finished by one person; an engineer may
 * reopen a finished one, which opens its next version from its fields
 * (specs/110-reopen-step).
 */
export const briefFlow = {
  version: 1,
  id: "brief",
  name: "Brief",
  reopen: { roles: ["engineering"] },
  steps: [
    {
      id: "draft",
      name: "Draft",
      fields: [
        {
          name: "goal",
          component: "textarea",
          props: { label: "Goal" },
          required: true,
        },
      ],
      rule: { minPeople: 1 },
    },
    {
      id: "review",
      name: "Review",
      fields: [
        {
          name: "verdict",
          component: "text",
          props: { label: "Verdict" },
          required: true,
        },
      ],
      rule: { minPeople: 1 },
    },
  ],
} as const;

/** One skill-free form step: a person fills the idea and approves it. */
export const noteFlow = {
  version: 1,
  id: "note",
  name: "Note",
  steps: [
    {
      id: "write",
      name: "Write",
      fields: [
        {
          name: "idea",
          component: "textarea",
          props: { label: "Idea" },
          required: true,
        },
      ],
      rule: { minPeople: 1 },
    },
  ],
} as const;

/** One form step one person finishes, which starts only where `form` finished. */
export const followFlow = {
  version: 1,
  id: "follow",
  name: "Follow",
  requires: ["pair"],
  steps: [
    {
      id: "next",
      name: "Next",
      skills: { revision: "revise-next" },
      fields: [
        {
          name: "plan",
          component: "text",
          props: { label: "Plan" },
          readOnly: true,
        },
      ],
      rule: { minPeople: 1 },
    },
  ],
} as const;

export const teamFile = {
  version: 1,
  members: [
    {
      email: "ana@example.com",
      name: "Ana",
      username: "ana",
      roles: ["product"],
    },
    {
      email: "bea@example.com",
      name: "Bea",
      username: "bea",
      roles: ["engineering"],
    },
  ],
} as const;
