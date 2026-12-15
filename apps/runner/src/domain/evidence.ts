// The run's evidence and usage over the main session and every child session
// (research R10, FR-026, poc-report.md decision 7). A missing count is never
// replaced by zero: usage is null when any session did not report it.
import type { RunRef } from "./names.ts";
import type { SessionRecord, Usage } from "./observed.ts";

/**
 * A session's usage, or null when it did not report it: no counts, an
 * assistant message without counts, or a failed session showing zero tokens.
 */
export function sessionUsage(record: SessionRecord): Usage | null {
  if (record.usage === null) return null;
  if (record.answersWithoutTokens > 0) return null;
  if (
    record.failed &&
    record.usage.inputTokens === 0 &&
    record.usage.outputTokens === 0
  )
    return null;
  return record.usage;
}

export function sumUsage(
  records: readonly SessionRecord[],
  unreadable: readonly string[],
): Usage | null {
  if (unreadable.length > 0 || records.length === 0) return null;
  const usages = records.map(sessionUsage);
  if (usages.some((u) => u === null)) return null;
  return (usages as readonly Usage[]).reduce(
    (sum, u) => ({
      inputTokens: sum.inputTokens + u.inputTokens,
      outputTokens: sum.outputTokens + u.outputTokens,
    }),
    { inputTokens: 0, outputTokens: 0 },
  );
}

export type EvidenceDocument = Readonly<{
  runId: string;
  attempt: number;
  sessions: readonly Readonly<{
    id: string;
    parentId: string | null;
    agent: string | null;
    model: string | null;
    messages: unknown;
    usage: Usage | null;
  }>[];
  unreadable: readonly string[];
}>;

/** The evidence document, or null when no session could be read. */
export function evidenceDocument(
  run: RunRef,
  records: readonly SessionRecord[],
  unreadable: readonly string[],
): EvidenceDocument | null {
  if (records.length === 0) return null;
  return {
    runId: run.runId,
    attempt: run.attempt,
    sessions: records.map((r) => ({
      id: r.id,
      parentId: r.parentId,
      agent: r.agent,
      model: r.model,
      messages: r.messages,
      usage: sessionUsage(r),
    })),
    unreadable: [...unreadable],
  };
}
