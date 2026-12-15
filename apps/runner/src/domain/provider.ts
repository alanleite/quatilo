// When the AI provider, not the answer, failed the main session's model, and
// what the result says ran (specs/018-workspace-models, research R1 to R3,
// FR-010, FR-014, FR-015). OpenCode classifies every provider error; this
// maps its types to the fallback reasons and decides when a waiting retry
// counts.
import type { FallbackReason, Ran } from "@quatilo/contracts";

/** A provider error as OpenCode records it on the session's messages. */
export type ProviderError = Readonly<{
  type: string;
  status: number | null;
  message: string;
  retryAfterMs: number | null;
}>;

/**
 * The main session's last failed model call: `waiting` while OpenCode still
 * retries it, otherwise the session failed with it.
 */
export type MainProblem = Readonly<{ error: ProviderError; waiting: boolean }>;

/** A model and its thinking, as the request names them. */
export type ModelRef = Readonly<{ model: string; thinking?: string }>;

const reasons: Readonly<Record<string, FallbackReason>> = {
  "provider.auth": "credential-refused",
  "provider.quota": "usage-limit",
  "provider.go-limit": "usage-limit",
  "provider.rate-limit": "rate-limit",
  "provider.internal": "provider-unavailable",
  "provider.transport": "provider-unavailable",
};

/** The types OpenCode retries by itself, which count only on a long wait. */
const retried = new Set([
  "provider.rate-limit",
  "provider.internal",
  "provider.transport",
]);

/** A wait the provider asks for that the Runner does not sit through. */
export const longWaitMs = 30_000;

/**
 * The fallback reason of a provider error, or null for every other error:
 * a bad request, an unreadable answer, no route to the model, anything else.
 */
export const fallbackReason = (error: ProviderError): FallbackReason | null =>
  Object.hasOwn(reasons, error.type) ? (reasons[error.type] ?? null) : null;

/** Whether the main session's problem is a provider signal, and its reason. */
export function providerSignal(
  problem: MainProblem | null,
): Readonly<{ reason: FallbackReason; error: ProviderError }> | null {
  if (problem === null) return null;
  const reason = fallbackReason(problem.error);
  if (reason === null) return null;
  if (!problem.waiting) return { reason, error: problem.error };
  const longWait =
    retried.has(problem.error.type) &&
    problem.error.retryAfterMs !== null &&
    problem.error.retryAfterMs >= longWaitMs;
  return longWait ? { reason, error: problem.error } : null;
}

/** A fallback the run can move to: present and not the primary itself. */
export const usableFallback = (
  primary: ModelRef,
  fallback: ModelRef | undefined,
): ModelRef | null =>
  fallback === undefined ||
  (fallback.model === primary.model && fallback.thinking === primary.thinking)
    ? null
    : fallback;

/** What the result says ran: the model, its thinking and why it fell back. */
export const ranOf = (
  model: ModelRef,
  fallback: FallbackReason | null,
): Ran => ({
  model: model.model,
  thinking: model.thinking ?? null,
  fallback,
});

/**
 * The provider's message as a fact keeps it: every run of 24 or more
 * key-like characters, base64 and dots included, replaced, since a refusal may echo part of a key, then
 * cut to 300 characters.
 */
export const maskedMessage = (message: string): string =>
  message.replace(/[A-Za-z0-9_\-./+=]{24,}/g, "…").slice(0, 300);

/** The one message the Runner sends after a switch, read by the model as input. */
export const resumeText =
  "The AI provider refused or failed the previous model call, so this session now runs on another model. Continue the task from where it stopped.";
