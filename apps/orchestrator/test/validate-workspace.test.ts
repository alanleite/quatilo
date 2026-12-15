import { expect, test } from "bun:test";
import { validateWorkspace } from "../src/app/validate-workspace";
import {
  implementYaml,
  modelsYaml,
  opencodeJson,
  skills,
} from "../src/testing/fixtures";
import { createFakeWorkspace } from "../src/testing/workspace.fake";

test("candidate validation reports invalid workspace files without a database", async () => {
  const workspace = createFakeWorkspace({
    listeners: { "bad.yaml": { version: 2 } },
    options: { mergePollSeconds: -1 },
  });
  const problems = await validateWorkspace(workspace);
  expect(problems.some((problem) => problem.includes("bad.yaml"))).toBe(true);
  expect(
    problems.some((problem) => problem.includes("orchestrator.yaml")),
  ).toBe(true);
  expect(problems.some((problem) => problem.includes("models.yaml"))).toBe(
    true,
  );
  expect(problems.some((problem) => problem.includes("opencode.json"))).toBe(
    true,
  );
});

test("candidate validation names the execution file and step for an undeclared model", async () => {
  const execution = structuredClone(implementYaml);
  if ("session" in execution.steps[0] && execution.steps[0].session)
    execution.steps[0].session.model = "unknown/model";
  const workspace = createFakeWorkspace({
    executions: { "custom.yaml": execution },
    skills,
    models: modelsYaml,
    opencode: opencodeJson,
  });
  expect(await validateWorkspace(workspace)).toContain(
    "custom.yaml: implement: the step's model unknown/model: the provider unknown is not declared in opencode.json",
  );
});

test("candidate validation identifies malformed model configuration files", async () => {
  const workspace = createFakeWorkspace({ models: {}, opencode: {} });
  const problems = await validateWorkspace(workspace);
  expect(problems.some((problem) => problem.includes("models.yaml"))).toBe(
    true,
  );
});

test("candidate validation refuses an unreadable optional environment file", async () => {
  const workspace = createFakeWorkspace({
    models: modelsYaml,
    opencode: opencodeJson,
    env: { unreadable: "permission denied" },
  });
  expect(await validateWorkspace(workspace)).toContain(
    ".env cannot be read: permission denied",
  );
});
