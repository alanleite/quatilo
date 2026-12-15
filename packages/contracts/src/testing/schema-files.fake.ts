import type { SchemaFiles } from "../ports";

/** Schema files kept in memory, optionally starting with some files. */
export function fakeSchemaFiles(
  initial: Readonly<Record<string, string>> = {},
): SchemaFiles {
  const files = new Map(Object.entries(initial));
  return {
    list: () => [...files.keys()].toSorted(),
    read: (name) => files.get(name),
    write: (name, content) => {
      files.set(name, content);
    },
    remove: (name) => {
      files.delete(name);
    },
  };
}
