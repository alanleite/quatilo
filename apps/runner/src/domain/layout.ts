// What the run folder holds before the container starts (data-model.md
// RunLayout, FR-008 to FR-010): each input file at `versions/<name>/<path>`,
// the person's input at `input/input.json`, and an empty `output/files/`.
import type { StepRequest } from "./request.ts";

export type LayoutSource =
  | Readonly<{ kind: "content"; hash: string }>
  | Readonly<{ kind: "text"; text: string }>;

export type LayoutFile = Readonly<{ path: string; source: LayoutSource }>;

export type RunLayout = Readonly<{
  /** Folders to create, parents first, relative to the run folder. */
  folders: readonly string[];
  /** Files to write, relative to the run folder; their parents are created too. */
  files: readonly LayoutFile[];
}>;

export function runLayout(
  request: Pick<StepRequest, "versions" | "input" | "code" | "readCode">,
): RunLayout {
  return {
    folders: [
      "versions",
      ...request.versions.map((a) => `versions/${a.name}`),
      "input",
      "output",
      "output/files",
      // A code run's working trees and their Git data (spec 015, research R4).
      ...(request.code === undefined && request.readCode === undefined
        ? []
        : ["repos", "git"]),
    ],
    files: [
      ...request.versions.flatMap((version) =>
        version.files.map((file) => ({
          path: `versions/${version.name}/${file.path}`,
          source: { kind: "content" as const, hash: file.hash },
        })),
      ),
      {
        path: "input/input.json",
        source: { kind: "text", text: JSON.stringify(request.input ?? null) },
      },
    ],
  };
}
