// The workspace as a local folder, read each time and never written
// (docs/architecture/decisions.md, "Workspace").
import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import { basename, join, sep } from "node:path";
import { load } from "js-yaml";
import type { FlowFile, WorkspaceFile, WorkspaceText } from "../domain/flow.ts";
import type { Workspace } from "../ports.ts";

const reasonOf = (error: unknown): string => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string"
    ? (message.split("\n")[0] ?? "")
    : String(error);
};

async function readParsed(
  path: string,
  format: "YAML" | "JSON",
): Promise<WorkspaceFile> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    return { unreadable: reasonOf(error) };
  }
  try {
    return { parsed: format === "YAML" ? load(text) : JSON.parse(text) };
  } catch (error) {
    return { unreadable: `not ${format}: ${reasonOf(error)}` };
  }
}

const readYaml = (path: string) => readParsed(path, "YAML");

async function readFolder(folder: string): Promise<readonly FlowFile[]> {
  let names: string[];
  try {
    names = await readdir(folder);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      try {
        await lstat(folder);
      } catch (linkError) {
        if ((linkError as NodeJS.ErrnoException).code === "ENOENT") return [];
      }
    }
    return [
      { file: basename(folder), content: { unreadable: reasonOf(error) } },
    ];
  }
  const yaml = names.filter((n) => /\.ya?ml$/.test(n)).toSorted();
  return Promise.all(
    yaml.map(async (file) => ({
      file,
      content: await readYaml(join(folder, file)),
    })),
  );
}

/** A file inside the folder, refused when a link takes it outside. */
async function readText(folder: string, path: string): Promise<WorkspaceText> {
  try {
    const root = await realpath(folder);
    const file = await realpath(join(folder, path));
    if (!file.startsWith(root + sep))
      return { unreadable: "it is outside the workspace" };
    return { text: await readFile(file, "utf8") };
  } catch (error) {
    return { unreadable: reasonOf(error) };
  }
}

export function createFolderWorkspace(folder: string): Workspace {
  return {
    catalog: () => readYaml(join(folder, "catalog.yaml")),
    options: () => readYaml(join(folder, "studio.yaml")),
    models: () => readYaml(join(folder, "models.yaml")),
    opencode: () => readParsed(join(folder, "opencode.json"), "JSON"),
    flows: () => readFolder(join(folder, "flows")),
    teams: () => readFolder(join(folder, "teams")),
    executions: () => readFolder(join(folder, "executions")),
    text: (path) => readText(folder, path),
  };
}
