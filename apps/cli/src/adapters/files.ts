// The data folder on the local disk; the state is readable only by its owner.

import { Database } from "bun:sqlite";
import { constants } from "node:fs";
import {
  chmod,
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  rmdir,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";
import { load } from "js-yaml";
import type { Entry } from "../domain/doctor.ts";
import { parseJournal } from "../domain/release.ts";
import { parseState } from "../domain/state.ts";
import type { Files } from "../ports.ts";
import { privateRoot, syncDirectory } from "./private-root.ts";

const upgradeLocks = new Map<string, Database | null>();

export const files: Files = {
  async kind(path, followLinks = true) {
    try {
      if (!followLinks)
        return (await lstat(path)).isDirectory() ? "folder" : "file";
      const s = await stat(path);
      return s.isDirectory() ? "folder" : s.isFile() ? "file" : null;
    } catch {
      return null;
    }
  },
  async makeFolder(path) {
    await mkdir(path, { recursive: true, mode: 0o700 });
  },
  async makePrivate(folder) {
    await chmod(folder, 0o700);
  },
  async createFile(path, content) {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    try {
      await writeFile(path, content, { mode: 0o600, flag: "wx" });
      return "created";
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return "exists";
      throw error;
    }
  },
  async inside(folder, parent) {
    const path = relative(await realpath(parent), await realpath(folder));
    return (
      path === "" ||
      (path !== ".." && !path.startsWith("../") && !isAbsolute(path))
    );
  },
  async readState(folder) {
    try {
      return parseState(
        JSON.parse(await readFile(join(folder, "state.json"), "utf8")),
      );
    } catch {
      return null;
    }
  },
  async writeState(folder, state) {
    const path = join(folder, "state.json");
    await writeFile(path, `${JSON.stringify(state, null, 2)}\n`, {
      mode: 0o600,
    });
    await chmod(path, 0o600);
  },
  async readJournal(folder) {
    const root = await privateRoot(folder);
    if (!root) return { kind: "invalid" };
    let file: Awaited<ReturnType<typeof open>>;
    try {
      file = await open(
        join(root, "upgrade-journal.json"),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ENOENT"
        ? { kind: "missing" }
        : { kind: "invalid" };
    }
    try {
      const info = await file.stat();
      if (
        !info.isFile() ||
        info.uid !== process.getuid?.() ||
        info.size > 64 * 1024
      )
        return { kind: "invalid" };
      const journal = parseJournal(JSON.parse(await file.readFile("utf8")));
      return journal
        ? { kind: "journal", value: journal }
        : { kind: "invalid" };
    } catch {
      return { kind: "invalid" };
    } finally {
      await file.close();
    }
  },
  async writeJournal(folder, journal) {
    const root = await privateRoot(folder);
    if (
      !root ||
      !parseJournal(journal) ||
      (await files.readJournal(root)).kind === "invalid"
    )
      throw new Error("invalid upgrade journal or directory");
    const temporary = await mkdtemp(join(root, ".journal-"));
    const path = join(temporary, "journal");
    try {
      const file = await open(
        path,
        constants.O_WRONLY |
          constants.O_CREAT |
          constants.O_EXCL |
          constants.O_NOFOLLOW,
        0o600,
      );
      try {
        await file.writeFile(`${JSON.stringify(journal)}\n`);
        await file.sync();
      } finally {
        await file.close();
      }
      await rename(path, join(root, "upgrade-journal.json"));
      await syncDirectory(root);
    } finally {
      await unlink(path).catch((error) => {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      });
      await rmdir(temporary);
    }
  },
  async clearJournal(folder, journal) {
    const root = await privateRoot(folder);
    if (!root) return false;
    const current = await files.readJournal(root);
    if (
      current.kind !== "journal" ||
      JSON.stringify(current.value) !== JSON.stringify(journal)
    )
      return false;
    try {
      const path = join(root, "upgrade-journal.json");
      if (journal.forceUpgrade || journal.forceRollback) {
        const history = join(root, "upgrade-history");
        await mkdir(history, { mode: 0o700 }).catch((error) => {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        });
        const info = await lstat(history);
        if (
          !info.isDirectory() ||
          info.uid !== process.getuid?.() ||
          (info.mode & 0o077) !== 0
        )
          return false;
        await syncDirectory(root);
        const entry = await mkdtemp(join(history, "entry-"));
        await link(path, join(entry, "journal.json"));
        await syncDirectory(entry);
        await syncDirectory(history);
      }
      await unlink(path);
      await syncDirectory(root);
      return true;
    } catch {
      return false;
    }
  },
  async lockUpgrade(folder) {
    const root = await privateRoot(folder);
    if (!root) return { kind: "unavailable" };
    const path = join(root, "upgrade.lock");
    if (upgradeLocks.has(path)) return { kind: "busy" };
    upgradeLocks.set(path, null);
    try {
      const file = await open(
        path,
        constants.O_RDWR |
          constants.O_CREAT |
          constants.O_NOFOLLOW |
          constants.O_NONBLOCK,
        0o600,
      );
      try {
        const info = await file.stat();
        if (
          !info.isFile() ||
          info.uid !== process.getuid?.() ||
          info.nlink !== 1
        )
          return { kind: "unavailable" };
        await file.chmod(0o600);
      } finally {
        await file.close();
      }
      const db = new Database(path);
      try {
        db.exec("PRAGMA busy_timeout = 0");
        db.exec("BEGIN EXCLUSIVE");
      } catch (error) {
        db.close();
        return String(error).includes("database is locked")
          ? { kind: "busy" }
          : { kind: "unavailable" };
      }
      upgradeLocks.set(path, db);
      return {
        kind: "locked",
        async release() {
          if (upgradeLocks.get(path) !== db) return;
          db.close();
          upgradeLocks.delete(path);
        },
      };
    } catch {
      return { kind: "unavailable" };
    } finally {
      if (upgradeLocks.get(path) === null) upgradeLocks.delete(path);
    }
  },
  async writeJson(path, content) {
    await writeFile(path, `${JSON.stringify(content, null, 2)}\n`);
  },
  async readText(path) {
    try {
      return await readFile(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  },
  async readYaml(path) {
    const text = await files.readText(path);
    return text === null ? null : load(text);
  },
  async entries(folder) {
    try {
      if (!(await stat(folder)).isDirectory()) return null;
      const found: Entry[] = [];
      const visit = async (relative: string): Promise<void> => {
        for (const entry of await readdir(join(folder, relative), {
          withFileTypes: true,
        })) {
          // shortcut: listing stops at 10k entries; a credentials folder holds a few files.
          if (found.length >= 10_000) return;
          const path = relative ? `${relative}/${entry.name}` : entry.name;
          const kind = entry.isSymbolicLink()
            ? "link"
            : entry.isDirectory()
              ? "folder"
              : entry.isFile()
                ? "file"
                : "other";
          found.push({ path, kind });
          if (kind === "folder") await visit(path);
        }
      };
      await visit("");
      return found;
    } catch {
      return null;
    }
  },
  async writeSecret(path, content) {
    const file = await open(
      path,
      constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW,
      0o600,
    );
    try {
      await file.chmod(0o600);
      await file.truncate(0);
      await file.writeFile(content);
    } finally {
      await file.close();
    }
  },
};
