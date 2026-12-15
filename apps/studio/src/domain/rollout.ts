import { rolloutSchema } from "@quatilo/contracts";
import type { ContentRead } from "./content.ts";
import type { FileRef } from "./run.ts";

/** Checks only the exact root pair; read answers are already hash-verified. */
export function rolloutProblems(
  files: readonly FileRef[],
  reads: ReadonlyMap<string, ContentRead>,
): string[] {
  return (["spec.md", "rollout.json"] as const).flatMap((path) => {
    const matches = files.filter((file) => file.path === path);
    if (matches.length !== 1) return [`${path} must occur exactly once`];
    const read = reads.get(path);
    if (read?.kind !== "found") return [`${path} cannot be read`];
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(read.bytes);
      if (path === "spec.md")
        return text.length === 0 ? ["spec.md is empty"] : [];
      return rolloutSchema.safeParse(JSON.parse(text)).success
        ? []
        : ["rollout.json is invalid"];
    } catch {
      return [`${path} is invalid`];
    }
  });
}
