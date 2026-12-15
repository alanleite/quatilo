// The step request, validated with the shared schema of `@quatilo/contracts`
// (safe names, paths, hashes, paths unique ignoring case and never a folder
// of another) plus the Runner's own rule: the timeout at or below the
// configured ceiling (data-model.md StepRequest, FR-004). Every problem is
// returned at once.
import {
  filePathProblem,
  type StepRequest as SharedStepRequest,
  stepRequestSchema,
} from "@quatilo/contracts";
import type { RunnerConfig } from "./config.ts";

export type StepRequest = Readonly<SharedStepRequest>;

export type RequestRefused = Readonly<{
  kind: "request-refused";
  problems: readonly string[];
}>;

export const isRequestRefused = (value: unknown): value is RequestRefused =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "request-refused";

/** Why a relative path is refused, or null when it is safe. */
export const pathProblem = filePathProblem;

/** The request's timeout when it is a number above the ceiling. */
function timeoutProblem(raw: unknown, ceiling: number): readonly string[] {
  const timeout = (raw as { session?: { timeoutSeconds?: unknown } } | null)
    ?.session?.timeoutSeconds;
  return typeof timeout === "number" && timeout > ceiling
    ? [
        `session.timeoutSeconds: must be at most the configured ceiling of ${ceiling} seconds`,
      ]
    : [];
}

export function validateRequest(
  raw: unknown,
  config: Pick<RunnerConfig, "timeoutCeilingSeconds" | "previewHost">,
): StepRequest | RequestRefused {
  const parsed = stepRequestSchema.safeParse(raw);
  const problems = [
    ...(parsed.success
      ? []
      : parsed.error.issues.map(
          (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
        )),
    ...timeoutProblem(raw, config.timeoutCeilingSeconds),
    ...(parsed.success &&
    parsed.data.session.preview !== undefined &&
    config.previewHost === undefined
      ? ["session.preview: requires previewHost in the Runner configuration"]
      : []),
  ];
  if (parsed.success && problems.length === 0) return parsed.data;
  return { kind: "request-refused", problems };
}
