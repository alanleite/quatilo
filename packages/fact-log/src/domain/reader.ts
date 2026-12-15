// Pure decisions of a reader (research R9, R10).
import type { Refusal, ValidationResult } from "@quatilo/contracts";
import type { StoppedAt } from "./errors.ts";

/** A fact as the store holds it: the read form, not yet validated. */
export type StoredFact = Readonly<Record<string, unknown>> &
  Readonly<{ order: number }>;

export type FactDecision<E> =
  | Readonly<{ action: "idle" }>
  | Readonly<{ action: "handle"; fact: E; at: StoppedAt }>
  | Readonly<{ action: "stop"; at: StoppedAt; refusal: Refusal }>;

/** Whether a reader name can key a position. */
export function isReaderName(name: unknown): name is string {
  return typeof name === "string" && name !== "";
}

/** The readable identity of a stored fact, for reports. */
export function stoppedAt(stored: StoredFact): StoppedAt {
  return {
    order: stored.order,
    ...(typeof stored.id === "string" ? { id: stored.id } : {}),
    ...(typeof stored.type === "string" ? { type: stored.type } : {}),
    ...(typeof stored.version === "number" ? { version: stored.version } : {}),
  };
}

/**
 * What to do with the next stored fact: nothing when there is none, handle it
 * once the contract validated and converted it, or stop before it when the
 * contract refuses it (FR-015).
 */
export function decideFact<E>(
  stored: StoredFact | null,
  validate: (input: unknown) => ValidationResult<E>,
): FactDecision<E> {
  if (stored === null) return { action: "idle" };
  const at = stoppedAt(stored);
  const result = validate(stored);
  if (!result.ok) return { action: "stop", at, refusal: result.refusal };
  return { action: "handle", fact: result.event, at };
}

/**
 * A handler's own network calls can fail with errors that look like a lost
 * connection, so a handler error counts as one only when the reader's
 * transaction lost its connection too. Anything else stops the reader with no
 * retry (FR-016).
 */
export function decideHandlerFailure(
  input: Readonly<{
    looksLikeLostConnection: boolean;
    transactionAlive: boolean;
  }>,
): "reconnect" | "stop" {
  return input.looksLikeLostConnection && !input.transactionAlive
    ? "reconnect"
    : "stop";
}

export type StepOutcome = "handled" | "idle" | "lost";

export type NextAction =
  | Readonly<{ action: "end" }>
  | Readonly<{ action: "step" }>
  | Readonly<{ action: "wait"; wakeable: boolean }>;

/**
 * What the reader does after one step: go on after a handled fact, wait for a
 * notification or the poll when idle (unless one already came), and wait the
 * poll without waking after a lost connection (FR-017).
 */
export function decideNext(
  input: Readonly<{ outcome: StepOutcome; stopped: boolean; woken: boolean }>,
): NextAction {
  if (input.stopped) return { action: "end" };
  if (input.outcome === "handled") return { action: "step" };
  if (input.outcome === "lost") return { action: "wait", wakeable: false };
  return input.woken ? { action: "step" } : { action: "wait", wakeable: true };
}
