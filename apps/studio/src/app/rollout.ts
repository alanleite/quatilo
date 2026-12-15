import { rolloutProblems } from "../domain/rollout.ts";
import type { FileRef } from "../domain/run.ts";
import type { ContentStore } from "../ports.ts";

/** Read while the artifact is locked, without leaking store errors or hashes. */
export async function checkRollout(
  content: ContentStore,
  files: readonly FileRef[],
): Promise<string[]> {
  const reads = await Promise.all(
    ["spec.md", "rollout.json"].map(async (path) => {
      const matches = files.filter((file) => file.path === path);
      if (matches.length !== 1)
        return [path, { kind: "missing" } as const] as const;
      try {
        return [path, await content.read(matches[0].hash)] as const;
      } catch {
        return [path, { kind: "failed", reason: "" } as const] as const;
      }
    }),
  );
  return rolloutProblems(files, new Map(reads));
}
