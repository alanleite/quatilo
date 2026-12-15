import { createOpenCodeSession } from "../../src/adapters/opencode-session.ts";
import { agentSessionSuite } from "../../src/testing/agent-session.contract.ts";
import {
  cheapModel,
  goModel,
  mainModel,
  newIds,
  startOpenCode,
} from "./opencode-container.ts";
import { integrationFile } from "./setup.ts";

const file = integrationFile("agent-session", { credentials: true });

agentSessionSuite("opencode", async () => {
  const running = await startOpenCode(file.folder());
  return {
    session: createOpenCodeSession(),
    connection: running.connection,
    model: mainModel,
    subagents: {
      skill: "orchestrate",
      children: [
        { agent: "child-a", model: goModel },
        { agent: "child-b", model: cheapModel },
      ],
    },
    permissionSkill: "ask",
    questionSkill: "question",
    plainSkill: "write-output",
    refusedModel: "synthetic/refused",
    rejectedModel: "synthetic/rejected",
    ids: newIds,
    close: running.close,
  };
});
