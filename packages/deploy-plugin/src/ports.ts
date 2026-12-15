import type { Action, Target } from "./domain/deploy.ts";

export type DeployStore = {
  readonly apply: (
    operation: Action["operation"] | "observe",
    target: Target,
  ) => Promise<"applied" | "unknown" | "conflict">;
};
