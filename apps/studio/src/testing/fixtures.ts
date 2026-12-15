// Workspace content and decisions for tests: a catalog, flows, options and a
// team, as parsed YAML.

import { type ModelsFile, parseModels } from "@quatilo/contracts";
import { type Catalog, isProblems, parseCatalog } from "../domain/catalog.ts";
import type { Context, WorkspaceModels } from "../domain/decisions.ts";
import { type Flow, parseFlow } from "../domain/flow.ts";
import type { StudioOptions } from "../domain/workspace.ts";

export const catalogYaml = {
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
};

export const catalog = parseCatalog(catalogYaml) as Catalog;

export const optionsYaml = {
  version: 1,
  session: { contextLimit: 200000, timeoutSeconds: 900 },
};

export const options: StudioOptions = {
  session: optionsYaml.session,
  instructions: null,
};

/** `models.yaml`: the default and the fallback, each with its thinking. */
export const modelsYaml = {
  version: 1,
  default: { model: "openrouter/anthropic/claude-haiku-5.5", thinking: "low" },
  fallback: { model: "opencode-go/claude-haiku-5-5", thinking: "low" },
};

/** `opencode.json`, declaring the providers of `modelsYaml` and one more. */
export const opencodeJson = {
  $schema: "https://opencode.ai/config.json",
  provider: {
    openrouter: { options: { apiKey: "{file:/run/secrets/openrouter}" } },
    "opencode-go": { options: { apiKey: "{file:/run/secrets/opencode-go}" } },
    openai: { options: { apiKey: "{file:/run/secrets/openai}" } },
  },
};

export const providers: readonly string[] = Object.keys(opencodeJson.provider);

export const models: WorkspaceModels = {
  file: parseModels(modelsYaml, providers) as ModelsFile,
  providers,
};

/** A form, then an AI step with start and revision skills. */
export const ideaYaml = {
  version: 1,
  id: "idea",
  name: "Idea",
  steps: [
    {
      id: "describe",
      name: "Describe the idea",
      skills: { revision: "revise-idea" },
      fields: [
        {
          name: "idea",
          component: "textarea",
          props: { label: "What is the idea?" },
          required: true,
        },
      ],
      rule: { minPeople: 1 },
    },
    {
      id: "shape",
      name: "Shape the idea",
      skills: { start: "shape-idea", revision: "reshape-idea" },
      fields: [
        {
          name: "problem",
          component: "textarea",
          props: { label: "Problem" },
          readOnly: true,
          required: true,
        },
        {
          name: "audience",
          component: "textarea",
          props: { label: "Audience" },
          readOnly: true,
          required: true,
        },
      ],
      rule: { minPeople: 1 },
    },
  ],
};

/** A step that two roles approve, with a minimum of two people. */
export const reviewYaml = {
  version: 1,
  id: "review",
  name: "Review",
  steps: [
    {
      id: "spec",
      name: "Specify",
      skills: { revision: "revise-spec" },
      fields: [
        {
          name: "notes",
          component: "text",
          props: { label: "Notes" },
        },
        {
          name: "size",
          component: "number",
          props: { label: "Size" },
        },
      ],
      rule: { minPeople: 2, roles: ["product", "engineering"] },
    },
  ],
};

export const flowOf = (yaml: unknown): Flow => {
  const flow = parseFlow(yaml, catalog);
  if (isProblems(flow)) throw new Error(flow.problems.join("; "));
  return flow;
};

export const idea = flowOf(ideaYaml);
export const review = flowOf(reviewYaml);

export const teamYaml = {
  version: 1,
  members: [
    {
      email: "ana@example.com",
      name: "Ana",
      username: "ana",
      roles: ["product"],
    },
    {
      email: "caio@example.com",
      name: "Caio",
      username: "caio",
      roles: ["engineering", "product"],
    },
    {
      email: "bea@example.com",
      name: "Bea",
      username: "bea",
      roles: ["engineering"],
    },
    { email: "dan@example.com", name: "Dan", username: "dan", roles: [] },
  ],
};

let counter = 0;

/** A context with fresh ids, the fixture catalog and options. */
export function context(now = "2026-12-08T12:00:00.000Z"): Context {
  return {
    now,
    ids: Array.from({ length: 24 }, () => {
      counter += 1;
      return `10000000-0000-4000-8000-${counter.toString(16).padStart(12, "0")}`;
    }),
    catalog,
    options,
    models,
  };
}
