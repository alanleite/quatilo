// An in-memory disk of folders, files and states.
import type { Entry } from "../domain/doctor.ts";
import type { State } from "../domain/state.ts";
import { parseJournal } from "../domain/release.ts";
import type { Files } from "../ports.ts";

export type FakeFiles = Readonly<{
  files: Files;
  folders: Set<string>;
  /** The folders made private, in order. */
  privateFolders: string[];
  written: Map<string, unknown>;
  states: Map<string, State>;
  /** Symbolic links, listed by `entries` and never followed. */
  links: Set<string>;
}>;

export function createFakeFiles(
  folders: readonly string[] = [],
  fileList: readonly string[] = [],
): FakeFiles {
  const folderSet = new Set(folders);
  const written = new Map<string, unknown>(fileList.map((f) => [f, ""]));
  const states = new Map<string, State>();
  const locks = new Set<string>();
  const links = new Set<string>();
  const privateFolders: string[] = [];
  const parents = (path: string) =>
    path
      .split("/")
      .slice(1, -1)
      .map((_, i, parts) => `/${parts.slice(0, i + 1).join("/")}`);
  return {
    folders: folderSet,
    privateFolders,
    written,
    states,
    links,
    files: {
      async entries(folder) {
        if (!folderSet.has(folder)) return null;
        const prefix = `${folder}/`;
        const under = (paths: Iterable<string>, kind: Entry["kind"]) =>
          [...paths]
            .filter((path) => path.startsWith(prefix))
            .map((path) => ({ path: path.slice(prefix.length), kind }));
        return [
          ...under(folderSet, "folder"),
          ...under(written.keys(), "file"),
          ...under(links, "link"),
        ];
      },
      kind: async (path) =>
        folderSet.has(path) ? "folder" : written.has(path) ? "file" : null,
      async makeFolder(path) {
        for (const parent of parents(path)) folderSet.add(parent);
        folderSet.add(path);
      },
      async makePrivate(folder) {
        if (!folderSet.has(folder)) throw new Error(`${folder} is no folder`);
        privateFolders.push(folder);
      },
      async createFile(path, content) {
        if (written.has(path) || folderSet.has(path)) return "exists";
        for (const parent of parents(path)) folderSet.add(parent);
        written.set(path, content);
        return "created";
      },
      inside: async (folder, parent) =>
        folder === parent || folder.startsWith(`${parent}/`),
      readState: async (folder) => structuredClone(states.get(folder) ?? null),
      async writeState(folder, state) {
        states.set(folder, structuredClone(state));
      },
      async readJournal(folder) {
        const path = `${folder}/upgrade-journal.json`;
        if (!written.has(path)) return { kind: "missing" };
        const value = parseJournal(written.get(path));
        return value ? { kind: "journal", value } : { kind: "invalid" };
      },
      async writeJournal(folder, journal) {
        const value = parseJournal(journal);
        const path = `${folder}/upgrade-journal.json`;
        if (
          !folderSet.has(folder) ||
          !value ||
          (written.has(path) && !parseJournal(written.get(path)))
        )
          throw new Error("invalid journal");
        written.set(path, structuredClone(value));
      },
      async clearJournal(folder, journal) {
        const path = `${folder}/upgrade-journal.json`;
        if (JSON.stringify(written.get(path)) !== JSON.stringify(journal))
          return false;
        if (journal.forceUpgrade || journal.forceRollback)
          written.set(
            `${folder}/upgrade-history/${written.size}`,
            structuredClone(journal),
          );
        written.delete(path);
        return true;
      },
      async lockUpgrade(folder) {
        if (!folderSet.has(folder)) return { kind: "unavailable" };
        if (locks.has(folder)) return { kind: "busy" };
        locks.add(folder);
        let held = true;
        return {
          kind: "locked",
          async release() {
            if (!held) return;
            held = false;
            locks.delete(folder);
          },
        };
      },
      async writeJson(path, content) {
        written.set(path, structuredClone(content));
      },
      readText: async (path) => {
        const value = written.get(path);
        return typeof value === "string" ? value : null;
      },
      readYaml: async (path) => written.get(path) ?? null,
      async writeSecret(path, content) {
        written.set(path, content);
      },
    },
  };
}
