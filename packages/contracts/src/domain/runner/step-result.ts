import { z } from "zod";
import { contentHash, filePath, safeName } from "./step-request";

/**
 * The Runner's result, as docs/architecture/runner.md "The result" and
 * "Outcomes" define it: exactly one diagnostic from the closed list, `null`
 * only on `succeeded`, and the output only on `succeeded`.
 */

export const runOutcomes = [
  "succeeded",
  "failed",
  "interrupted",
  "lost",
] as const;

/** The page's closed list; a new diagnostic is a change to this contract. */
export const runDiagnostics = [
  "session-error",
  "timeout",
  "out-of-memory",
  "container-failed",
  "image-missing",
  "content-missing",
  "content-mismatch",
  "output-invalid",
  "runner-failed",
  "cancelled",
  "session-unreachable",
  "prompt-unconfirmed",
  "container-not-removed",
  "request-invalid",
  "repository-failed",
  "branch-moved",
  "code-host-failed",
  "provider-failed",
  "integration-unavailable",
] as const;

export type RunOutcome = (typeof runOutcomes)[number];
export type RunDiagnostic = (typeof runDiagnostics)[number];

/** The outcome each diagnostic goes with, from the page's table. */
export const diagnosticOutcome: Readonly<
  Record<RunDiagnostic, Exclude<RunOutcome, "succeeded">>
> = {
  "session-error": "failed",
  timeout: "failed",
  "out-of-memory": "failed",
  "container-failed": "failed",
  "image-missing": "failed",
  "content-missing": "failed",
  "content-mismatch": "failed",
  "output-invalid": "failed",
  "runner-failed": "failed",
  cancelled: "interrupted",
  "session-unreachable": "lost",
  "prompt-unconfirmed": "lost",
  "container-not-removed": "lost",
  "request-invalid": "failed",
  "repository-failed": "failed",
  "branch-moved": "failed",
  "code-host-failed": "failed",
  "provider-failed": "failed",
  "integration-unavailable": "failed",
};

/** Why a run moved its main session to the fallback (specs/018-workspace-models). */
export const fallbackReasons = [
  "credential-refused",
  "usage-limit",
  "rate-limit",
  "provider-unavailable",
] as const;

export type FallbackReason = (typeof fallbackReasons)[number];

/**
 * The model and thinking the main session ran on at the end, and why it
 * fell back, or null when it ended on its primary.
 */
export const ranObject = z.strictObject({
  model: z.string().min(1),
  thinking: z.string().min(1).nullable(),
  fallback: z.enum(fallbackReasons).nullable(),
});

export type Ran = z.infer<typeof ranObject>;

const count = z.number().int().nonnegative();

/** A Git commit id: 40 or 64 lowercase hexadecimal characters. */
export const commitPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

const commit = z.string().regex(commitPattern);

/**
 * What a code session did in each declared repository
 * (specs/015-runner-repositories, contracts/step-request.md).
 */
export const codeReport = z.strictObject({
  branch: z.string().min(1),
  repositories: z.array(
    z.strictObject({
      service: safeName,
      startCommit: commit,
      endCommit: commit,
      pushed: z.boolean(),
      pullRequest: z
        .strictObject({
          number: z.number().int().positive(),
          url: z.string().min(1),
        })
        .nullable(),
    }),
  ),
});

export type CodeReport = z.infer<typeof codeReport>;

/**
 * The result's fields without the rules between them, so an event payload can
 * hold a result and still export as a JSON Schema.
 */
export const stepResultObject = z.strictObject({
  runId: safeName,
  attempt: z.number().int().positive(),
  outcome: z.enum(runOutcomes),
  diagnostic: z.enum(runDiagnostics).nullable(),
  output: z
    .strictObject({
      files: z.array(
        z.strictObject({
          path: z.string().min(1),
          hash: contentHash,
          size: count,
        }),
      ),
    })
    .nullable(),
  usage: z.strictObject({ inputTokens: count, outputTokens: count }).nullable(),
  evidence: z.strictObject({ messages: contentHash }).nullable(),
  durationMs: count,
  /** Only on a succeeded code session. */
  code: codeReport.optional(),
  /** Null when no main session was created; absent only in results from before it. */
  ran: ranObject.nullable().optional(),
});

export const stepResultSchema = stepResultObject
  .extend({
    output: z
      .strictObject({
        files: z.array(
          z.strictObject({ path: filePath, hash: contentHash, size: count }),
        ),
      })
      .nullable(),
  })
  .superRefine((result, ctx) => {
    const succeeded = result.outcome === "succeeded";
    if (succeeded !== (result.diagnostic === null))
      ctx.addIssue({
        code: "custom",
        message:
          "diagnostic must be null exactly when the outcome is succeeded",
        path: ["diagnostic"],
      });
    if (succeeded !== (result.output !== null))
      ctx.addIssue({
        code: "custom",
        message: "output must be present exactly when the outcome is succeeded",
        path: ["output"],
      });
    if (result.code !== undefined && !succeeded)
      ctx.addIssue({
        code: "custom",
        message: "code must be absent unless the outcome is succeeded",
        path: ["code"],
      });
    if (
      result.diagnostic !== null &&
      diagnosticOutcome[result.diagnostic] !== result.outcome
    )
      ctx.addIssue({
        code: "custom",
        message: `${result.diagnostic} goes with the outcome ${diagnosticOutcome[result.diagnostic]}`,
        path: ["outcome"],
      });
  });

export type StepResult = z.infer<typeof stepResultSchema>;
