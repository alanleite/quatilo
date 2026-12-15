import {
  mkdir,
  mkdtemp,
  open,
  readdir,
  rename,
  rm,
  rmdir,
} from "node:fs/promises";
import { join } from "node:path";
import {
  configuredRunner,
  inactiveCodeToken,
  type RunnerSettings,
} from "../domain/state";
import { createCandidateValidator } from "./candidate-validation";
import { syncDirectory } from "./private-root";
import { readReleaseFile } from "./version-identity";

async function writePrivate(path: string, content: string): Promise<void> {
  const file = await open(path, "wx", 0o600);
  try {
    await file.writeFile(content);
    await file.sync();
  } finally {
    await file.close();
  }
}

export function createRunnerConfiguration(
  root: string,
  version: string,
  workspace: string,
  generation: string,
) {
  const path = join(root, "runner.json");
  const tokenName = `code-token-${generation}`;
  const tokenFile = join(root, tokenName);
  let activeToken: string | undefined;
  return {
    async save(settings: RunnerSettings): Promise<readonly string[]> {
      const auth = "auth" in settings ? settings.auth : undefined;
      const base = await readReleaseFile(root, "runner.json", 1024 * 1024);
      let current: unknown;
      try {
        current =
          base &&
          JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(base));
      } catch {
        return ["runner.json is not valid JSON"];
      }
      const plan = configuredRunner(current, settings, root, tokenName);
      if (!plan)
        return [
          "runner.json must be a JSON object in the installation directory",
        ];
      if (plan.makeCache)
        await mkdir(plan.cacheFolder, { recursive: true, mode: 0o700 });
      const staging = await mkdtemp(join(root, ".runner-config-"));
      const candidate = join(staging, "runner.json");
      let tokenCreated = false;
      let committed = false;
      try {
        if (auth?.kind === "token") {
          await writePrivate(tokenFile, auth.token);
          tokenCreated = true;
          await syncDirectory(root);
        }
        await writePrivate(
          candidate,
          `${JSON.stringify(plan.config, null, 2)}\n`,
        );
        const validate = createCandidateValidator({
          workspace,
          services: ["runner"],
          runnerConfig: candidate,
        });
        const problems = await validate(version);
        if (problems.length) return problems;
        await rename(candidate, path);
        committed = true;
        activeToken = auth?.kind === "token" ? tokenName : undefined;
        await syncDirectory(root);
        return [];
      } finally {
        if (tokenCreated && !committed) await rm(tokenFile, { force: true });
        await rm(candidate, { force: true });
        await rmdir(staging);
      }
    },
    async clean(): Promise<void> {
      for (const name of await readdir(root)) {
        if (inactiveCodeToken(name, activeToken))
          await rm(join(root, name), { force: true });
      }
    },
  };
}
