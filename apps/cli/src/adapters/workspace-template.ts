// The default workspace `quatilo init` writes: the repository's example
// workspace, read from `examples/workspace` when the CLI runs from the
// repository, or from the asset `build-assets` made and the release binary
// embeds, so a release needs no repository. The asset also carries the
// registry's simulated plugins, built, for `init --demo`.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { load } from "js-yaml";
import { parseTemplate, type Template } from "../domain/init.ts";
import { buildSimulators } from "./simulators.ts";

export const templateAsset = "quatilo-workspace-template.json";

/** Never part of the template: local settings and installed packages. */
const skipped = (name: string) =>
  name === "node_modules" || /^\.env(?:\.|$)/i.test(name);

const list = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : [];

const strings = (value: unknown): readonly string[] =>
  list(value).filter((v): v is string => typeof v === "string");

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)[key]
    : undefined;

/** Reads a workspace folder as a template; a file that is not UTF-8 text, or a link, is refused. */
async function readTemplateFolder(
  repository: string,
  demo: boolean,
  metafiles?: unknown[],
): Promise<Template> {
  const root = join(repository, "examples/workspace");
  const files: { path: string; content: string }[] = [];
  const walk = async (relative: string): Promise<void> => {
    const entries = await readdir(join(root, relative), {
      withFileTypes: true,
    });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (skipped(entry.name)) continue;
      const path = relative === "" ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile())
        files.push({
          path,
          content: new TextDecoder("utf-8", { fatal: true }).decode(
            await readFile(join(root, path)),
          ),
        });
      else throw new Error(`${path} is neither a file nor a folder`);
    }
  };
  await walk("");
  const parsed = (prefix: string) =>
    files
      .filter((f) => f.path.startsWith(prefix) && f.path.endsWith(".yaml"))
      .map((f) => load(f.content));
  const roles = new Set([
    ...parsed("flows/").flatMap((flow) =>
      list(field(flow, "steps")).flatMap((step) =>
        strings(field(field(step, "rule"), "roles")),
      ),
    ),
    ...parsed("executions/").flatMap((execution) =>
      strings(field(field(execution, "restart"), "roles")),
    ),
  ]);
  const models = load(
    files.find((f) => f.path === "models.yaml")?.content ?? "",
  );
  const providers = new Set(
    ["default", "fallback"].flatMap((key) => {
      const model = field(field(models, key), "model");
      return typeof model === "string" && model.includes("/")
        ? [model.slice(0, model.indexOf("/"))]
        : [];
    }),
  );
  const template = parseTemplate({
    files,
    roles: [...roles].sort(),
    providers: [...providers],
  });
  if (!template) throw new Error(`${root} is not a valid workspace template`);
  if (!demo) return template;
  const registry = files.find((file) => file.path === "plugins/plugins.yaml");
  if (!registry) throw new Error(`${root} has no example plugin registry`);
  return {
    ...template,
    simulators: await buildSimulators(repository, registry.content, metafiles),
  };
}

/**
 * The template asset: the example workspace and its simulated plugins; with a
 * metafile path, the simulators' bundled inputs, for the release's notices.
 */
export async function buildTemplateAsset(
  repository: string,
  metafile?: string,
): Promise<string> {
  const metafiles: unknown[] = [];
  const asset = JSON.stringify(
    await readTemplateFolder(repository, true, metafiles),
  );
  if (metafile !== undefined)
    await Bun.write(
      metafile,
      JSON.stringify({
        outputs: Object.fromEntries(
          metafiles.flatMap((built, index) =>
            Object.entries(
              (built as { outputs?: Record<string, unknown> }).outputs ?? {},
            ).map(([path, output]) => [`${index}/${path}`, output]),
          ),
        ),
      }),
    );
  return asset;
}

/**
 * The embedded template in a release binary, otherwise the repository's
 * example workspace, with its simulated plugins built only for `demo`.
 */
export async function readTemplate(
  repository: string,
  demo = false,
): Promise<Template | string> {
  const embedded = Bun.embeddedFiles.find(
    (file) => "name" in file && file.name === templateAsset,
  );
  try {
    if (embedded) {
      const template = parseTemplate(JSON.parse(await embedded.text()));
      return template ?? "the embedded workspace template is invalid";
    }
    return await readTemplateFolder(repository, demo);
  } catch (error) {
    return `the workspace template cannot be read: ${(error as Error).message}`;
  }
}
