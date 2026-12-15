import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { SchemaFiles } from "../ports";

/** Schema files in a folder on disk; only regular files are listed. */
export function diskSchemaFiles(dir: string): SchemaFiles {
  return {
    list: () =>
      existsSync(dir)
        ? readdirSync(dir, { withFileTypes: true })
            .filter((entry) => entry.isFile())
            .map((entry) => entry.name)
            .toSorted()
        : [],
    read: (name) => {
      const path = join(dir, name);
      return existsSync(path) ? readFileSync(path, "utf8") : undefined;
    },
    write: (name, content) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, name), content);
    },
    remove: (name) => rmSync(join(dir, name), { force: true }),
  };
}
