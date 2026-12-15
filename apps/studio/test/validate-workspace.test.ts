import { expect, test } from "bun:test";
import { validateWorkspace } from "../src/app/validate-workspace";
import {
  catalogYaml,
  ideaYaml,
  modelsYaml,
  opencodeJson,
  optionsYaml,
} from "../src/testing/fixtures";
import { createFakeWorkspace } from "../src/testing/workspace.fake";

test("candidate validation reports unreadable configuration without a database", async () => {
  const { workspace } = createFakeWorkspace();
  const problems = await validateWorkspace(workspace);
  for (const file of [
    "catalog.yaml",
    "studio.yaml",
    "models.yaml",
    "opencode.json",
  ])
    expect(problems.some((problem) => problem.includes(file))).toBe(true);
});

test("candidate validation reports a flow's undeclared model provider", async () => {
  const flow = structuredClone(ideaYaml);
  Object.assign(flow.steps[0], {
    session: { model: "unknown/model" },
  });
  const { workspace } = createFakeWorkspace({
    catalog: { parsed: catalogYaml },
    options: { parsed: optionsYaml },
    models: { parsed: modelsYaml },
    opencode: { parsed: opencodeJson },
    teams: [],
    flows: [{ file: "idea.yaml", content: { parsed: flow } }],
  });
  expect(await validateWorkspace(workspace)).toContain(
    "idea.yaml: describe: the step's model unknown/model: the provider unknown is not declared in opencode.json",
  );
});
