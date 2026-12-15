import { constants } from "node:fs";
import { lstat, open, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, parse } from "node:path";

export async function privateRoot(root: string): Promise<string | null> {
  if (!isAbsolute(root)) return null;
  try {
    const path = await realpath(root);
    const uid = process.getuid?.();
    const leaf = await lstat(path);
    if (
      uid === undefined ||
      !leaf.isDirectory() ||
      leaf.uid !== uid ||
      (leaf.mode & 0o077) !== 0
    )
      return null;
    for (let current = path; ; current = dirname(current)) {
      const entry = await stat(current);
      if (entry.uid !== 0 && entry.uid !== uid) return null;
      if ((entry.mode & 0o022) !== 0 && (entry.mode & 0o1000) === 0)
        return null;
      if (current === parse(current).root) break;
    }
    return path;
  } catch {
    return null;
  }
}

export async function syncDirectory(path: string): Promise<void> {
  const directory = await open(
    path,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );
  try {
    if (!(await directory.stat()).isDirectory())
      throw new Error("not a directory");
    await directory.sync();
  } finally {
    await directory.close();
  }
}
