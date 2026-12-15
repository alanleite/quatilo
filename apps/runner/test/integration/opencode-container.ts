// Starts one hardened OpenCode container on the test workspace and the test
// credentials, for the AgentSession contract and the proof of concept.
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createDockerContainers } from "../../src/adapters/docker-containers.ts";
import { createOpenCodeSession } from "../../src/adapters/opencode-session.ts";
import type { RunnerConfig } from "../../src/domain/config.ts";
import type { ContainerSpec } from "../../src/domain/container-spec.ts";
import type { Connection } from "../../src/domain/observed.ts";
import { testConfig, testSpec, uniqueRunId } from "../fixtures/requests.ts";
import { credentialsPath, goModel, sessionWorkspace } from "./setup.ts";

export { goModel };

export const cheapModel = "synthetic/child";
export const mainModel = "synthetic/main";

export const newIds = () => {
  const hex = randomUUID().replaceAll("-", "");
  return { sessionId: `ses_${hex}`, messageId: `msg_${hex}` };
};

export type RunningOpenCode = Readonly<{
  connection: Connection;
  spec: ContainerSpec;
  runFolder: string;
  close: () => Promise<void>;
}>;

export async function startOpenCode(
  folder: string,
  overrides: Partial<Record<keyof RunnerConfig, unknown>> = {},
): Promise<RunningOpenCode> {
  const containers = createDockerContainers();
  const session = createOpenCodeSession();
  const runId = uniqueRunId("oc");
  const runFolder = join(folder, runId);
  for (const dir of ["versions", "input", "output"])
    mkdirSync(join(runFolder, dir), { recursive: true });
  writeFileSync(join(runFolder, "input", "input.json"), "null");
  const password = randomUUID();
  const spec = testSpec({
    runId,
    runFolder,
    workspace: sessionWorkspace(),
    serverPassword: password,
    config: testConfig({ credentialsFolder: credentialsPath(), ...overrides }),
  });
  const started = await containers.start(spec);
  const close = async () => {
    await containers.remove(spec.name);
    rmSync(runFolder, { recursive: true, force: true });
  };
  if (started.kind !== "started") {
    await close();
    throw new Error(`OpenCode did not start: ${started.reason}`);
  }
  const connection = { endpoint: started.endpoint, password };
  const deadline = Date.now() + 60_000;
  while (!(await session.ready(connection))) {
    if (Date.now() > deadline) {
      await close();
      throw new Error("OpenCode never became ready");
    }
    await Bun.sleep(250);
  }
  return { connection, spec, runFolder, close };
}
