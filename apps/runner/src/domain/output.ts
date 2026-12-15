// What the session wrote, decided from a listing that never follows links
// (data-model.md Output, FR-027, FR-028, CI-005). Paths are relative to the
// run folder, with `/`.
export type OutputEntry = Readonly<{
  path: string;
  /** A link, a device or a pipe is `other`. */
  kind: "file" | "folder" | "other";
  size: number;
}>;

export const outputFolder = "output";
export const filesFolder = "output/files";

export type OutputFile = Readonly<{
  /** Relative to `output/files/`, as the result lists it. */
  path: string;
  /** Relative to the run folder, to read it. */
  source: string;
  size: number;
}>;

export type OutputDecision =
  | Readonly<{ kind: "invalid"; reason: string }>
  | Readonly<{
      kind: "collect";
      /** Every file under `output/files/`, in path order. */
      files: readonly OutputFile[];
    }>;

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Anything under `output/` other than `output/files/` is ignored. */
export function decideOutput(entries: readonly OutputEntry[]): OutputDecision {
  const at = (path: string) => entries.find((e) => e.path === path);
  if (at(outputFolder)?.kind !== "folder")
    return { kind: "invalid", reason: "output/ is not a folder" };
  if (at(filesFolder)?.kind !== "folder")
    return { kind: "invalid", reason: "output/files/ is not a folder" };
  const under = entries.filter((e) => e.path.startsWith(`${filesFolder}/`));
  const other = under.find((e) => e.kind === "other");
  if (other !== undefined)
    return {
      kind: "invalid",
      reason: `${other.path} is not a plain file or folder`,
    };
  return {
    kind: "collect",
    files: under
      .filter((e) => e.kind === "file")
      .map((e) => ({
        path: e.path.slice(filesFolder.length + 1),
        source: e.path,
        size: e.size,
      }))
      .toSorted((a, b) => compare(a.path, b.path)),
  };
}
