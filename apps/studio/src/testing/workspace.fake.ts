// The in-memory Workspace: a test sets each file's parsed content.
import type { FlowFile, WorkspaceFile } from "../domain/flow.ts";
import type { TeamFile } from "../domain/workspace.ts";
import type { Workspace } from "../ports.ts";

export type FakeWorkspaceFiles = {
  catalog: WorkspaceFile;
  options: WorkspaceFile;
  models: WorkspaceFile;
  opencode: WorkspaceFile;
  flows: FlowFile[];
  teams: TeamFile[];
  /** The files of `executions/`; none when absent. */
  executions?: FlowFile[];
  /** Text files by relative path, such as a round text. */
  texts?: Record<string, string>;
};

export type FakeWorkspace = Readonly<{
  workspace: Workspace;
  files: FakeWorkspaceFiles;
}>;

export function createFakeWorkspace(
  files: FakeWorkspaceFiles = {
    catalog: { unreadable: "no such file" },
    options: { unreadable: "no such file" },
    models: { unreadable: "no such file" },
    opencode: { unreadable: "no such file" },
    flows: [],
    teams: [],
  },
): FakeWorkspace {
  return {
    files,
    workspace: {
      catalog: async () => structuredClone(files.catalog),
      options: async () => structuredClone(files.options),
      models: async () => structuredClone(files.models),
      opencode: async () => structuredClone(files.opencode),
      flows: async () =>
        structuredClone(files.flows).toSorted((a, b) =>
          a.file.localeCompare(b.file),
        ),
      teams: async () =>
        structuredClone(files.teams).toSorted((a, b) =>
          a.file.localeCompare(b.file),
        ),
      executions: async () =>
        structuredClone(files.executions ?? []).toSorted((a, b) =>
          a.file.localeCompare(b.file),
        ),
      text: async (path) => {
        const text = files.texts?.[path];
        return text === undefined ? { unreadable: "no such file" } : { text };
      },
    },
  };
}
