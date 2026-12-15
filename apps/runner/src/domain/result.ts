// The page's result (data-model.md Result, FR-026, FR-032), in the shape of
// the shared contract `stepResultSchema`: the output only on `succeeded`;
// usage and evidence whatever the outcome.
import type { CodeReport, Ran, StepResult } from "@quatilo/contracts";
import type { RunRef } from "./names.ts";
import type { Usage } from "./observed.ts";
import type { Decision } from "./outcome.ts";

export type RunResult = Readonly<StepResult>;

export type RunOutput = NonNullable<RunResult["output"]>;

export type ResultFile = RunOutput["files"][number];

export function buildResult(
  input: Readonly<{
    run: RunRef;
    decision: Decision;
    output: RunOutput | null;
    usage: Usage | null;
    evidenceHash: string | null;
    durationMs: number;
    /** A code run's report (spec 015), kept only on `succeeded`. */
    code?: CodeReport | null;
    /** What the main session ran on at the end; null when none was created. */
    ran: Ran | null;
  }>,
): RunResult {
  return {
    runId: input.run.runId,
    attempt: input.run.attempt,
    outcome: input.decision.outcome,
    diagnostic: input.decision.diagnostic,
    output: input.decision.outcome === "succeeded" ? input.output : null,
    usage: input.usage,
    evidence:
      input.evidenceHash === null ? null : { messages: input.evidenceHash },
    durationMs: Math.max(0, Math.round(input.durationMs)),
    ...(input.decision.outcome === "succeeded" &&
    input.code !== undefined &&
    input.code !== null
      ? { code: input.code }
      : {}),
    ran: input.ran,
  };
}
