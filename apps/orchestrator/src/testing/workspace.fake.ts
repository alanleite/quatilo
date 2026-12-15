// The in-memory Workspace: the files a test sets, read as the folder would
// give them.
import type { WorkspaceFile } from "../domain/workspace.ts";
import type { Workspace } from "../ports.ts";

export type WorkspaceContent = {
  listeners: Record<string, unknown>;
  executions: Record<string, unknown>;
  services: Record<string, unknown>;
  skills: string[];
  options: unknown | null;
  env: string | null | Readonly<{ unreadable: string }>;
  models: unknown | null;
  opencode: unknown | null;
};

export type FakeWorkspace = Workspace & Readonly<{ content: WorkspaceContent }>;

const filesOf = (folder: Record<string, unknown>): readonly WorkspaceFile[] =>
  Object.keys(folder)
    .toSorted()
    .map((file) => ({ file, content: { parsed: folder[file] } }));

/** A workspace whose `content` a test changes between reads. */
export function createFakeWorkspace(
  initial: Partial<WorkspaceContent> = {},
): FakeWorkspace {
  const content: WorkspaceContent = {
    listeners: {},
    executions: {},
    services: {},
    skills: [],
    options: null,
    env: null,
    models: null,
    opencode: null,
    ...initial,
  };
  return {
    content,
    listeners: async () => filesOf(content.listeners),
    executions: async () => filesOf(content.executions),
    services: async () => filesOf(content.services),
    models: async () => ({
      file: "models.yaml",
      content:
        content.models === null
          ? { unreadable: "missing" }
          : { parsed: content.models },
    }),
    opencode: async () => ({
      file: "opencode.json",
      content:
        content.opencode === null
          ? { unreadable: "missing" }
          : { parsed: content.opencode },
    }),
    skills: async () => [...content.skills].toSorted(),
    options: async () =>
      content.options === null
        ? null
        : { file: "orchestrator.yaml", content: { parsed: content.options } },
    env: async () => content.env,
  };
}
