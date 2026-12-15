import { workspaceContract } from "../src/testing/workspace.contract.ts";
import { createFakeWorkspace } from "../src/testing/workspace.fake.ts";

workspaceContract("fake", async (seed) =>
  createFakeWorkspace({
    listeners: seed.listeners,
    executions: seed.executions,
    services: seed.services,
    skills: [...seed.skills],
    options: seed.options,
    env: seed.env,
    models: seed.models,
    opencode: seed.opencode,
  }),
);
