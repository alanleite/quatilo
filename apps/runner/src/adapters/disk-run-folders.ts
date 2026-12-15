// Run folders on the local disk under the configured runs folder, and the
// places under the limit (research R5, contracts/cli.md Places).
//
// A place is `<runsFolder>/places/<index>.lock`, held by an exclusive SQLite
// transaction for as long as the run holds the place. The operating system
// drops the lock when the process dies, so a dead command frees its place
// with nobody's action. The output is listed with lstat and read with
// O_NOFOLLOW, never following a link (CI-005).
import { Database } from "bun:sqlite";
import { constants } from "node:fs";
import {
  cp,
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import type { Cancellation } from "../domain/cancellation.ts";
import { isLeftoverMarker, type RunnerOwner } from "../domain/identity.ts";
import type { Place } from "../domain/observed.ts";
import {
  filesFolder,
  type OutputEntry,
  outputFolder,
} from "../domain/output.ts";
import { pathProblem } from "../domain/request.ts";
import type { Clock, RunFolders } from "../ports.ts";

const code = (error: unknown): string | undefined =>
  (error as { code?: string } | null)?.code;

const reasonOf = (error: unknown): string => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : String(error);
};

type Stat = Awaited<ReturnType<typeof lstat>>;

const kindOf = (stat: Stat): OutputEntry["kind"] =>
  stat.isFile() ? "file" : stat.isDirectory() ? "folder" : "other";

const entryOf = (path: string, stat: Stat): OutputEntry => {
  const kind = kindOf(stat);
  return { path, kind, size: kind === "file" ? Number(stat.size) : 0 };
};

const lstatOrNull = async (path: string): Promise<Stat | null> => {
  try {
    return await lstat(path);
  } catch (error) {
    if (code(error) === "ENOENT") return null;
    throw error;
  }
};

/**
 * Every lock this process holds. Bun closes a Database it collects, which
 * would drop its lock while the run still needs it, so each held lock stays
 * reachable from here until it is released.
 */
const liveLocks = new Set<Database>();

/** The file at a run folder's root naming who created it; never mounted. */
export const markerFile = "runner.json";

/** Whether SQLite refused because another connection holds the lock. */
const isLockContention = (error: unknown): boolean =>
  code(error)?.startsWith("SQLITE_BUSY") === true ||
  reasonOf(error).includes("database is locked");

/**
 * Tries to hold one place's lock: `busy` when another connection holds it,
 * `failed` when the lock file cannot be opened or locked for another reason.
 */
function tryLock(file: string): Database | "busy" | "failed" {
  let db: Database;
  try {
    db = new Database(file, { create: true });
  } catch {
    return "failed";
  }
  try {
    db.exec("PRAGMA busy_timeout = 0");
    db.exec("BEGIN EXCLUSIVE");
    return db;
  } catch (error) {
    db.close();
    return isLockContention(error) ? "busy" : "failed";
  }
}

export function createDiskRunFolders(
  input: Readonly<{
    runsFolder: string;
    runsAtOnce: number;
    clock: Clock;
    /** How long to wait between tries for a place; one second by default. */
    retryMs?: number;
    /** This process's owner, written in every folder it creates (spec 006, FR-010). */
    owner: RunnerOwner;
  }>,
): RunFolders {
  const created = new Set<string>();
  const held = new Map<number, Database>();
  const placesFolder = join(input.runsFolder, "places");
  const pathOf = (name: string) => join(input.runsFolder, name);

  /** A free place, null when every place is held, `failed` when the places cannot be used. */
  const tryPlaces = async (): Promise<Place | null | "failed"> => {
    try {
      await mkdir(placesFolder, { recursive: true });
    } catch {
      return "failed";
    }
    for (let index = 0; index < input.runsAtOnce; index += 1) {
      if (held.has(index)) continue;
      const db = tryLock(join(placesFolder, `${index}.lock`));
      if (db === "failed") return "failed";
      if (db !== "busy") {
        held.set(index, db);
        liveLocks.add(db);
        return { index };
      }
    }
    return null;
  };

  const release = async (place: Place): Promise<void> => {
    const db = held.get(place.index);
    if (db === undefined) return;
    held.delete(place.index);
    liveLocks.delete(db);
    try {
      db.exec("ROLLBACK");
    } finally {
      db.close();
    }
  };

  /** Every folder from the run folder down to `path` is a real folder, not a link. */
  const realFolders = async (base: string, path: string): Promise<boolean> => {
    const segments = path.split("/").slice(0, -1);
    for (let i = 1; i <= segments.length; i += 1) {
      const stat = await lstatOrNull(join(base, ...segments.slice(0, i)));
      if (stat === null || !stat.isDirectory()) return false;
    }
    return true;
  };

  const walk = async (
    base: string,
    folder: string,
  ): Promise<readonly OutputEntry[]> => {
    const names = (await readdir(join(base, folder))).toSorted();
    const found: OutputEntry[] = [];
    for (const name of names) {
      const path = `${folder}/${name}`;
      const stat = await lstat(join(base, path));
      found.push(entryOf(path, stat));
      if (stat.isDirectory()) found.push(...(await walk(base, path)));
    }
    return found;
  };

  return {
    async takePlace(cancellation: Cancellation) {
      for (;;) {
        if (cancellation.requested()) return "cancelled";
        const place = await tryPlaces();
        if (place === "failed") return "failed";
        if (place !== null) {
          if (!cancellation.requested()) return place;
          await release(place);
          return "cancelled";
        }
        await input.clock.sleep(input.retryMs ?? 1000, cancellation.signal);
      }
    },

    release,

    async exists(name) {
      try {
        return (await lstatOrNull(pathOf(name))) !== null;
      } catch {
        // Whatever cannot be checked counts as taken.
        return true;
      }
    },

    path: pathOf,

    async copyWorkspace(name, workspace, credentials) {
      if (!created.has(name)) return "failed";
      try {
        const source = await realpath(workspace);
        const isEnvironmentName = (path: string) =>
          /^\.env(?:\.|$)/i.test(basename(path));
        const environments: { dev: number; ino: number }[] = [];
        const collectEnvironmentFiles = async (
          folder: string,
          insideEnvironment = false,
        ): Promise<void> => {
          for (const entry of await readdir(folder, { withFileTypes: true })) {
            const path = join(folder, entry.name);
            const file = await lstat(path);
            const environment = insideEnvironment || isEnvironmentName(path);
            if (environment)
              environments.push(
                file.isSymbolicLink() ? await stat(path) : file,
              );
            if (file.isDirectory())
              await collectEnvironmentFiles(path, environment);
          }
        };
        await collectEnvironmentFiles(source);
        const isEnv = (file: { dev: number; ino: number }) =>
          environments.some(
            (env) => file.dev === env.dev && file.ino === env.ino,
          );
        const hasEnvironmentFile = async (folder: string): Promise<boolean> => {
          for (const entry of await readdir(folder, { withFileTypes: true })) {
            const path = join(folder, entry.name);
            const file = await lstat(path);
            if (isEnvironmentName(path) || isEnv(file)) return true;
            if (file.isSymbolicLink()) return true;
            if (file.isDirectory() && (await hasEnvironmentFile(path)))
              return true;
          }
          return false;
        };
        if (await hasEnvironmentFile(credentials)) return "failed";
        await cp(source, join(pathOf(name), "workspace"), {
          recursive: true,
          verbatimSymlinks: true,
          filter: async (path) => {
            if (path === source) return true;
            const file = await lstat(path);
            return (
              !isEnvironmentName(path) && !file.isSymbolicLink() && !isEnv(file)
            );
          },
        });
        return "copied";
      } catch {
        return "failed";
      }
    },

    async create(name, layout, content) {
      const base = pathOf(name);
      try {
        await mkdir(base);
      } catch (error) {
        if (code(error) === "EEXIST") return { kind: "taken" };
        return { kind: "failed", reason: reasonOf(error) };
      }
      created.add(name);
      try {
        const { name: runner, instance, command } = input.owner;
        await writeFile(
          join(base, markerFile),
          JSON.stringify({ name: runner, instance, command }),
          { flag: "wx" },
        );
        for (const folder of layout.folders)
          await mkdir(join(base, folder), { recursive: true });
        for (const file of layout.files) {
          const target = join(base, file.path);
          const inside = relative(base, target);
          if (
            pathProblem(file.path) !== null ||
            inside.startsWith("..") ||
            inside === ""
          )
            return { kind: "failed", reason: `unsafe path ${file.path}` };
          await mkdir(dirname(target), { recursive: true });
          if (file.source.kind === "text") {
            await writeFile(target, file.source.text, { flag: "wx" });
            continue;
          }
          const read = await content(file.source.hash);
          if (read.kind !== "found")
            return {
              kind: "content",
              hash: file.source.hash,
              problem: read.kind,
            };
          await writeFile(target, read.bytes, { flag: "wx" });
        }
        return { kind: "created", path: base };
      } catch (error) {
        return { kind: "failed", reason: reasonOf(error) };
      }
    },

    async listOutput(name) {
      const base = pathOf(name);
      try {
        const run = await lstat(base);
        if (!run.isDirectory()) return "failed";
        const output = await lstatOrNull(join(base, outputFolder));
        if (output === null) return [];
        if (!output.isDirectory()) return [entryOf(outputFolder, output)];
        const files = await lstatOrNull(join(base, filesFolder));
        const under =
          files?.isDirectory() === true ? await walk(base, filesFolder) : [];
        return [
          entryOf(outputFolder, output),
          ...(files === null ? [] : [entryOf(filesFolder, files)]),
          ...under,
        ].toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
      } catch {
        return "failed";
      }
    },

    async readOutput(name, path) {
      const allowed =
        path.startsWith(`${filesFolder}/`) && pathProblem(path) === null;
      if (!allowed) return "failed";
      const base = pathOf(name);
      try {
        if (!(await realFolders(base, path))) return "failed";
        const file = await open(
          join(base, path),
          constants.O_RDONLY | constants.O_NOFOLLOW,
        );
        try {
          if (!(await file.stat()).isFile()) return "failed";
          return new Uint8Array(await file.readFile());
        } finally {
          await file.close();
        }
      } catch {
        return "failed";
      }
    },

    async writeText(name, path, text) {
      if (!created.has(name) || pathProblem(path) !== null) return "failed";
      const base = pathOf(name);
      try {
        if (!(await realFolders(base, path))) return "failed";
        await writeFile(join(base, path), text, { flag: "wx" });
        return "written";
      } catch {
        return "failed";
      }
    },

    async remove(name) {
      if (!created.has(name)) return "not-created";
      try {
        await rm(pathOf(name), { recursive: true, force: true });
        created.delete(name);
        return "removed";
      } catch {
        return "failed";
      }
    },

    async leftovers() {
      let names: string[];
      try {
        names = await readdir(input.runsFolder);
      } catch (error) {
        return code(error) === "ENOENT" ? [] : "failed";
      }
      const found: string[] = [];
      for (const name of names.toSorted())
        if (await isLeftover(name)) found.push(name);
      return found;
    },

    async removeLeftover(name) {
      if (!(await isLeftover(name))) return "refused";
      try {
        await rm(pathOf(name), { recursive: true, force: true });
        return "removed";
      } catch {
        return "failed";
      }
    },
  };

  /**
   * A real folder of the runs folder, not one this process created, whose
   * marker, read without following links, names this owner's name and command.
   */
  async function isLeftover(name: string): Promise<boolean> {
    if (created.has(name) || name === "places" || name.includes("/"))
      return false;
    try {
      const stat = await lstatOrNull(pathOf(name));
      if (stat === null || !stat.isDirectory()) return false;
      const file = await open(
        join(pathOf(name), markerFile),
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
      try {
        return isLeftoverMarker(
          JSON.parse(await file.readFile("utf8")),
          input.owner,
        );
      } finally {
        await file.close();
      }
    } catch {
      return false;
    }
  }
}
