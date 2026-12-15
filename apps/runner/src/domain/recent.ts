// The main session's recent messages, newest first, as OpenCode lists them,
// and what counts after the resume message (specs/018-workspace-models,
// data-model.md AgentSession): the adapter reads them, these decide.

/** A structured error as OpenCode records it on a message (research R1). */
export type StructuredError = {
  type?: unknown;
  message?: unknown;
  status?: unknown;
  retryAfterMs?: unknown;
};

export type RecentMessage = {
  id?: string;
  type?: string;
  outcome?: string;
  error?: StructuredError;
  retry?: { error?: StructuredError };
};

/** How many of the main session's newest messages each snapshot reads. */
export const recentWindow = 10;

/**
 * The main session's messages after `since`, newest first: OpenCode's own
 * order, walked to the message whose id is `since`, never comparing ids.
 * When `since` is absent none can be attributed to the resumed session.
 */
export const after = (
  newestFirst: readonly RecentMessage[],
  since: string | null,
): readonly RecentMessage[] => {
  if (since === null) return newestFirst;
  const at = newestFirst.findIndex((m) => m.id === since);
  if (at >= 0) return newestFirst.slice(0, at);
  return [];
};

/**
 * Whether the main session failed: before a resume, as its session record
 * says; after one, only as its own end after the resume message says, since
 * the record may still be the first model's failure.
 */
export const mainFailedSince = (
  recentSince: readonly RecentMessage[],
  since: string | null,
  recordOutcome: string | undefined,
): boolean =>
  since === null
    ? recordOutcome === "failed"
    : recentSince.find((m) => m.type === "idle")?.outcome === "failed";
