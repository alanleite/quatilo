// The workspace as a local folder, read each time and never written
// (docs/architecture/decisions.md, "Workspace").
import { lstat, readdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { load } from "js-yaml";
import type { WorkspaceFile } from "../domain/workspace.ts";
import type { Workspace } from "../ports.ts";

const reasonOf = (error: unknown): string => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string"
    ? (message.split("\n")[0] ?? "")
    : String(error);
};

async function readYaml(path: string, file: string): Promise<WorkspaceFile> {
  let content: string;
  try {
    content = await readFile(path, "utf8");
  } catch (error) {
    return { file, content: { unreadable: reasonOf(error) } };
  }
  try {
    return { file, content: { parsed: load(content) } };
  } catch (error) {
    return { file, content: { unreadable: `not YAML: ${reasonOf(error)}` } };
  }
}

async function readFolder(folder: string): Promise<readonly WorkspaceFile[]> {
  let names: string[];
  try {
    names = await readdir(folder);
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === "ENOENT") {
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
  return Promise.all(yaml.map((file) => readYaml(join(folder, file), file)));
}

const exists = async (path: string) => {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
};

export function createFolderWorkspace(folder: string): Workspace {
  return {
    listeners: () => readFolder(join(folder, "listeners")),
    executions: () => readFolder(join(folder, "executions")),
    services: () => readFolder(join(folder, "services")),
    models: () => readYaml(join(folder, "models.yaml"), "models.yaml"),
    async opencode() {
      try {
        return {
          file: "opencode.json",
          content: {
            parsed: JSON.parse(
              await readFile(join(folder, "opencode.json"), "utf8"),
            ),
          },
        };
      } catch (error) {
        return {
          file: "opencode.json",
          content: { unreadable: reasonOf(error) },
        };
      }
    },
    async skills() {
      const root = join(folder, ".opencode", "skills");
      let names: string[];
      try {
        names = await readdir(root);
      } catch {
        return [];
      }
      const present = await Promise.all(
        names.map(async (n) =>
          (await exists(join(root, n, "SKILL.md"))) ? n : null,
        ),
      );
      return present.filter((n): n is string => n !== null).toSorted();
    },
    async options() {
      const path = join(folder, "orchestrator.yaml");
      try {
        await lstat(path);
      } catch (error) {
        return (error as NodeJS.ErrnoException).code === "ENOENT"
          ? null
          : {
              file: "orchestrator.yaml",
              content: { unreadable: reasonOf(error) },
            };
      }
      return readYaml(path, "orchestrator.yaml");
    },
    async env() {
      const path = join(folder, ".env");
      try {
        return await readFile(path, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          try {
            await lstat(path);
          } catch (linkError) {
            if ((linkError as NodeJS.ErrnoException).code === "ENOENT")
              return null;
          }
        }
        return { unreadable: reasonOf(error) };
      }
    },
  };
}
