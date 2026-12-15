/**
 * The folder of exported JSON Schema files, one file per name. The disk
 * adapter keeps them under packages/contracts/schemas; the fake keeps them in
 * memory.
 */
export type SchemaFiles = {
  /** Names of the files present, sorted; none when the folder does not exist. */
  list: () => readonly string[];
  /** The content of a file, or undefined when it is absent. */
  read: (name: string) => string | undefined;
  /** Creates or replaces a file, creating the folder when needed. */
  write: (name: string, content: string) => void;
  /** Removes one file; does nothing when it is absent. */
  remove: (name: string) => void;
};
