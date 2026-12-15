import { join } from "node:path";
import { load } from "js-yaml";
import { type Simulator, simulatorRegistry } from "../domain/simulators.ts";

const simulatorSources: Readonly<Record<string, string>> = {
  deploy: "packages/deploy-plugin/src/main.ts",
  flags: "packages/orchestrator-plugin-flags/src/main.ts",
  experiments: "apps/orchestrator/src/adapters/experiment-disk-plugin.ts",
  metrics: "examples/metrics-disk/index.js",
  alerts: "examples/alerts-disk-plugin/index.js",
};

/** Builds each simulator; `metafiles` collects each build's metafile, for the release's notices. */
export async function buildSimulators(
  repository: string,
  registry: string,
  metafiles?: unknown[],
): Promise<readonly Simulator[]> {
  const { plugins } = simulatorRegistry.parse(load(registry));
  return Promise.all(
    plugins.map(async (plugin) => {
      if (!Object.hasOwn(simulatorSources, plugin.capability))
        throw new Error(`no simulator for ${plugin.capability}`);
      const source = simulatorSources[plugin.capability];
      const result = await Bun.build({
        entrypoints: [join(repository, source)],
        target: "bun",
        metafile: metafiles !== undefined,
      });
      if (metafiles !== undefined) {
        if (!result.metafile)
          throw new Error(`no metafile for ${plugin.package}`);
        metafiles.push(result.metafile);
      }
      const [output, ...more] = result.outputs;
      if (!result.success || !output || more.length > 0)
        throw new Error(`cannot build ${plugin.package}`);
      return { ...plugin, code: await output.text() };
    }),
  );
}
