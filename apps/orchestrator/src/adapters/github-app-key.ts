import { constants } from "node:fs";
import { access, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";

export async function appKeyIsPrivate(
  path: string,
  workspace: string,
  repository: string,
): Promise<boolean> {
  try {
    if (!isAbsolute(path)) return false;
    const [key, ws, repo] = await Promise.all([
      realpath(path),
      realpath(workspace),
      realpath(repository),
    ]);
    await access(key, constants.R_OK);
    if (!(await stat(key)).isFile()) return false;
    return [ws, repo].every((folder) => {
      const from = relative(folder, key);
      return (
        from !== "" &&
        (from === ".." || from.startsWith(`..${sep}`) || isAbsolute(from))
      );
    });
  } catch {
    return false;
  }
}
