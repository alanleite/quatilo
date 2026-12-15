import {
  appendFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { load } from "js-yaml";
import { buildSimulators } from "../apps/cli/src/adapters/simulators.ts";
import {
  simulatorEnv,
  simulatorFiles,
  simulatorSeeds,
  simulatorVariables,
} from "../apps/cli/src/domain/simulators.ts";
import { pluginRegistry } from "../apps/orchestrator/src/domain/capability-plugins.ts";
import { parseEnv } from "../apps/orchestrator/src/domain/workspace.ts";

const repository = resolve(import.meta.dir, "..");

export async function prepareExampleLaunch(workspace: string, state: string) {
  const root = await realpath(workspace);
  const requested = resolve(state);
  const external = join(
    await realpath(dirname(requested)),
    basename(requested),
  );
  const fromWorkspace = relative(root, external);
  if (
    (fromWorkspace !== ".." && !fromWorkspace.startsWith("../")) ||
    /[\r\n]/.test(external)
  )
    throw new Error("use a new simulator state folder outside the workspace");
  const registry = join("plugins", "plugins.yaml");
  const expected = await readFile(
    join(repository, "examples/workspace", registry),
    "utf8",
  );
  if ((await readFile(join(root, registry), "utf8")) !== expected)
    throw new Error("use a copy of the example workspace's plugin registry");
  pluginRegistry.parse(load(expected));
  const now = new Date().toISOString();
  const variables = simulatorVariables(external, now);
  const modules = join(root, "node_modules");
  const envFile = join(root, ".env");
  const previous = (await Bun.file(envFile).exists())
    ? await readFile(envFile, "utf8")
    : "";
  const configured = parseEnv(previous);
  if (Object.keys(variables).some((name) => name in configured))
    throw new Error("this workspace already has simulator variables in .env");
  const existingModules = await lstat(modules).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    },
  );
  if (existingModules)
    throw new Error("use a copy of the example without node_modules");

  const installed = await mkdtemp(join(root, ".example-launch-"));
  let stateCreated = false;
  let modulesInstalled = false;
  try {
    for (const file of simulatorFiles(
      await buildSimulators(repository, expected),
    )) {
      const path = join(installed, file.path);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.content);
    }
    await mkdir(external);
    stateCreated = true;
    const seeds = simulatorSeeds(now);
    for (const path of seeds.folders) await mkdir(join(external, path));
    for (const file of seeds.files)
      await writeFile(join(external, file.path), file.content);
    await rename(installed, modules);
    modulesInstalled = true;
    await appendFile(envFile, `\n${simulatorEnv(variables)}`, { mode: 0o600 });
  } catch (error) {
    if (modulesInstalled) await rename(modules, installed);
    if (stateCreated) await rm(external, { recursive: true, force: true });
    throw error;
  } finally {
    await rm(installed, { recursive: true, force: true });
  }
  return variables;
}

if (import.meta.main) {
  const [workspace, state] = process.argv.slice(2);
  if (!workspace || !state)
    throw new Error(
      "usage: bun scripts/prepare-example-launch.ts <workspace> <new-state-folder>",
    );
  const variables = await prepareExampleLaunch(workspace, state);
  console.log(
    `Simulated launch providers installed. Metric inventory: ${variables.METRICS_SCENARIO_FILE}`,
  );
}
