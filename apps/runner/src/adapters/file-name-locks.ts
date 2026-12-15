// One Runner name per machine (spec 006, FR-004; research R2): a lock file
// `<folder>/quatilo-runner-<name>.lock`, held by an exclusive SQLite
// transaction for the rest of the process's life, as the places are. The
// operating system drops the lock when the process dies, so a killed Runner
// never blocks its own restart. A lock file that is a link, or that another
// user owns, is never opened.
import { Database } from "bun:sqlite";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import type { NameLocks } from "../ports.ts";

/** Locks this process holds, kept reachable so Bun never collects and closes one. */
const heldLocks = new Map<string, Database>();

const code = (error: unknown): string | undefined =>
  (error as { code?: string } | null)?.code;

const isContention = (error: unknown): boolean =>
  code(error)?.startsWith("SQLITE_BUSY") === true ||
  String((error as { message?: unknown } | null)?.message).includes(
    "database is locked",
  );

export function createFileNameLocks(
  input: Readonly<{ folder: string }>,
): NameLocks {
  const uid = process.getuid?.();
  return {
    async hold(name) {
      const file = join(input.folder, `quatilo-runner-${name}.lock`);
      if (heldLocks.has(file)) return "held";
      try {
        const stat = await lstat(file);
        if (!stat.isFile() || (uid !== undefined && stat.uid !== uid))
          return "failed";
      } catch (error) {
        if (code(error) !== "ENOENT") return "failed";
      }
      let db: Database;
      try {
        db = new Database(file, { create: true });
      } catch {
        return "failed";
      }
      try {
        db.exec("PRAGMA busy_timeout = 0");
        db.exec("BEGIN EXCLUSIVE");
      } catch (error) {
        db.close();
        return isContention(error) ? "taken" : "failed";
      }
      heldLocks.set(file, db);
      return "held";
    },
  };
}
