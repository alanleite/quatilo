// Run folders and places in memory. Several commands, and other processes,
// can share one runs folder; a test plants what a session would write,
// links included, and makes the disk fail.
import type { Cancellation } from "../domain/cancellation.ts";
import { isLeftoverMarker, type RunnerOwner } from "../domain/identity.ts";
import type { Place } from "../domain/observed.ts";
import {
  filesFolder,
  type OutputEntry,
  outputFolder,
} from "../domain/output.ts";
import { pathProblem } from "../domain/request.ts";
import type { RunFolders } from "../ports.ts";
import type { PlantedEntry } from "./run-folders.contract.ts";

type Node =
  | { kind: "file"; bytes: Uint8Array }
  | { kind: "folder" }
  | { kind: "link" };

type Holder = { owner: string };

type Shared = {
  disk: Map<string, Map<string, Node>>;
  places: (Holder | null)[];
  waiters: Set<() => void>;
  failing: Set<Operation>;
};

type Operation =
  | "place"
  | "create"
  | "copy-workspace"
  | "list"
  | "read"
  | "write"
  | "remove"
  | "leftovers";

export type FakeRunFolders = Readonly<{
  folders: RunFolders;
  /** Another command on the same runs folder: same disk and places, its own folders, and the owner given or the first one's. */
  another: (owner?: RunnerOwner) => RunFolders;
  /** A run folder with no marker, as one whose process died right after creating it. */
  bare: (name: string) => void;
  /** Takes a place for another process; `kill` ends it without releasing. */
  holdInAnotherProcess: () => Promise<Readonly<{ kill: () => Promise<void> }>>;
  /** Puts an entry in a run folder, as the session would. */
  plant: (name: string, path: string, entry: PlantedEntry) => void;
  /** A file's text in a run folder, or null. */
  fileText: (name: string, path: string) => string | null;
  /** Makes an operation fail from now on; `place`: the places cannot be written. */
  fail: (operation: Operation) => void;
  /** Places held right now. */
  held: () => number;
  /** Names of the run folders on the fake disk. */
  names: () => readonly string[];
}>;

const parents = (path: string): readonly string[] => {
  const segments = path.split("/");
  return segments.slice(1).map((_, i) => segments.slice(0, i + 1).join("/"));
};

export const fakeOwner: RunnerOwner = {
  name: "alpha",
  instance: "instance-now",
  command: "serve",
};

const markerFile = "runner.json";

export function createFakeRunFolders(
  options: Readonly<{
    runsFolder?: string;
    runsAtOnce?: number;
    owner?: RunnerOwner;
  }> = {},
): FakeRunFolders {
  const runsFolder = options.runsFolder ?? "/runs";
  const firstOwner = options.owner ?? fakeOwner;
  const shared: Shared = {
    disk: new Map(),
    places: Array.from({ length: options.runsAtOnce ?? 2 }, () => null),
    waiters: new Set(),
    failing: new Set(),
  };
  let commands = 0;

  const wake = () => {
    for (const waiter of [...shared.waiters]) waiter();
  };

  const tryTake = (owner: string): Place | null => {
    const index = shared.places.indexOf(null);
    if (index < 0) return null;
    shared.places[index] = { owner };
    return { index };
  };

  const command = (runner: RunnerOwner = firstOwner): RunFolders => {
    commands += 1;
    const owner = `command-${commands}`;
    const created = new Set<string>();
    const pathOf = (name: string) => `${runsFolder}/${name}`;
    const isLeftover = (name: string): boolean => {
      if (created.has(name)) return false;
      const marker = shared.disk.get(name)?.get(markerFile);
      if (marker?.kind !== "file") return false;
      try {
        return isLeftoverMarker(
          JSON.parse(new TextDecoder().decode(marker.bytes)),
          runner,
        );
      } catch {
        return false;
      }
    };

    return {
      takePlace: (cancellation: Cancellation) =>
        new Promise<Place | "cancelled" | "failed">((resolve) => {
          const attempt = () => {
            if (cancellation.requested()) {
              shared.waiters.delete(attempt);
              return resolve("cancelled");
            }
            if (shared.failing.has("place")) {
              shared.waiters.delete(attempt);
              return resolve("failed");
            }
            const place = tryTake(owner);
            if (place === null) return;
            shared.waiters.delete(attempt);
            resolve(place);
          };
          shared.waiters.add(attempt);
          cancellation.wait.then(attempt);
          attempt();
        }),
      release: async (place) => {
        if (shared.places[place.index]?.owner === owner) {
          shared.places[place.index] = null;
          wake();
        }
      },
      exists: async (name) => shared.disk.has(name),
      path: pathOf,
      copyWorkspace: async (name) =>
        created.has(name) && !shared.failing.has("copy-workspace")
          ? "copied"
          : "failed",
      create: async (name, layout, content) => {
        if (shared.disk.has(name)) return { kind: "taken" };
        if (shared.failing.has("create"))
          return { kind: "failed", reason: "disk failing" };
        const nodes = new Map<string, Node>();
        shared.disk.set(name, nodes);
        created.add(name);
        nodes.set(markerFile, {
          kind: "file",
          bytes: new TextEncoder().encode(
            JSON.stringify({
              name: runner.name,
              instance: runner.instance,
              command: runner.command,
            }),
          ),
        });
        for (const folder of layout.folders)
          for (const path of [...parents(folder), folder])
            nodes.set(path, { kind: "folder" });
        for (const file of layout.files) {
          if (pathProblem(file.path) !== null)
            return { kind: "failed", reason: `unsafe path ${file.path}` };
          for (const parent of parents(file.path))
            nodes.set(parent, { kind: "folder" });
          if (file.source.kind === "text") {
            nodes.set(file.path, {
              kind: "file",
              bytes: new TextEncoder().encode(file.source.text),
            });
            continue;
          }
          const read = await content(file.source.hash);
          if (read.kind !== "found")
            return {
              kind: "content",
              hash: file.source.hash,
              problem: read.kind,
            };
          nodes.set(file.path, { kind: "file", bytes: read.bytes.slice() });
        }
        return { kind: "created", path: pathOf(name) };
      },
      listOutput: async (name) => {
        const nodes = shared.disk.get(name);
        if (nodes === undefined || shared.failing.has("list")) return "failed";
        const visible = (path: string) =>
          parents(path).every(
            (p) =>
              !p.startsWith(outputFolder) || nodes.get(p)?.kind === "folder",
          );
        const listed = [...nodes.entries()].filter(
          ([path]) =>
            (path === outputFolder ||
              path === filesFolder ||
              path.startsWith(`${filesFolder}/`)) &&
            visible(path),
        );
        return listed
          .map(
            ([path, node]): OutputEntry => ({
              path,
              kind: node.kind === "link" ? "other" : node.kind,
              size: node.kind === "file" ? node.bytes.byteLength : 0,
            }),
          )
          .toSorted((a, b) => (a.path < b.path ? -1 : 1));
      },
      readOutput: async (name, path) => {
        const nodes = shared.disk.get(name);
        if (nodes === undefined || shared.failing.has("read")) return "failed";
        const allowed =
          path.startsWith(`${filesFolder}/`) && pathProblem(path) === null;
        if (!allowed) return "failed";
        if (!parents(path).every((p) => nodes.get(p)?.kind === "folder"))
          return "failed";
        const node = nodes.get(path);
        return node?.kind === "file" ? node.bytes.slice() : "failed";
      },
      writeText: async (name, path, text) => {
        const nodes = shared.disk.get(name);
        if (
          nodes === undefined ||
          !created.has(name) ||
          shared.failing.has("write") ||
          pathProblem(path) !== null ||
          nodes.has(path) ||
          !parents(path).every((p) => nodes.get(p)?.kind === "folder")
        )
          return "failed";
        nodes.set(path, {
          kind: "file",
          bytes: new TextEncoder().encode(text),
        });
        return "written";
      },
      remove: async (name) => {
        if (!created.has(name)) return "not-created";
        if (shared.failing.has("remove")) return "failed";
        shared.disk.delete(name);
        created.delete(name);
        return "removed";
      },
      leftovers: async () => {
        if (shared.failing.has("leftovers")) return "failed";
        return [...shared.disk.keys()].filter(isLeftover).toSorted();
      },
      removeLeftover: async (name) => {
        if (!isLeftover(name)) return "refused";
        if (shared.failing.has("remove")) return "failed";
        shared.disk.delete(name);
        return "removed";
      },
    };
  };

  return {
    folders: command(),
    another: command,
    bare: (name) => {
      shared.disk.set(name, new Map());
    },
    holdInAnotherProcess: async () => {
      commands += 1;
      const owner = `process-${commands}`;
      const place = await new Promise<Place>((resolve) => {
        const attempt = () => {
          const taken = tryTake(owner);
          if (taken === null) return;
          shared.waiters.delete(attempt);
          resolve(taken);
        };
        shared.waiters.add(attempt);
        attempt();
      });
      return {
        kill: async () => {
          if (shared.places[place.index]?.owner === owner) {
            shared.places[place.index] = null;
            wake();
          }
        },
      };
    },
    plant: (name, path, entry) => {
      const nodes = shared.disk.get(name);
      if (nodes === undefined) throw new Error(`no run folder ${name}`);
      for (const existing of [...nodes.keys()])
        if (existing.startsWith(`${path}/`)) nodes.delete(existing);
      for (const parent of parents(path))
        if (nodes.get(parent)?.kind !== "folder")
          nodes.set(parent, { kind: "folder" });
      nodes.set(
        path,
        entry.kind === "file"
          ? { kind: "file", bytes: new TextEncoder().encode(entry.text) }
          : { kind: entry.kind },
      );
    },
    fileText: (name, path) => {
      const node = shared.disk.get(name)?.get(path);
      return node?.kind === "file"
        ? new TextDecoder().decode(node.bytes)
        : null;
    },
    fail: (operation) => {
      shared.failing.add(operation);
    },
    held: () => shared.places.filter((p) => p !== null).length,
    names: () => [...shared.disk.keys()],
  };
}
