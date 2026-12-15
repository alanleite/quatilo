// The run events (research R11, FR-037): one JSON line per phase and one for
// the outcome, each with an event id, the time, the run id and the attempt.
// Each type names its details, and none holds a credential or a password.
import type { FallbackReason } from "@quatilo/contracts";
import type { RunRef } from "./names.ts";
import type { Decision, Diagnostic } from "./outcome.ts";

export type EventBody =
  | Readonly<{ type: "run.validated" }>
  | Readonly<{ type: "run.refused"; problems: readonly string[] }>
  | Readonly<{ type: "run.waiting-for-place" }>
  | Readonly<{ type: "run.place-taken"; place: number }>
  | Readonly<{ type: "run.prepared"; files: number }>
  | Readonly<{ type: "run.container-started"; container: string }>
  | Readonly<{
      type: "run.instructions-sent";
      sessionId: string;
      messageId: string;
      sends: number;
    }>
  | Readonly<{
      type: "run.permission-refused";
      kind: "permission" | "question";
      sessionId: string;
      requestId: string;
      refused: boolean;
    }>
  | Readonly<{
      type: "run.stopping";
      reason:
        | "timeout"
        | "cancelled"
        | "session-error"
        | "lease-lost"
        | "provider-failed";
    }>
  /** The main session moved to the fallback (spec 018, FR-015). */
  | Readonly<{
      type: "run.model-fallback";
      from: Readonly<{ model: string; thinking: string | null }>;
      to: Readonly<{ model: string; thinking: string | null }>;
      reason: FallbackReason;
      error: Readonly<{ type: string; status: number | null; message: string }>;
    }>
  | Readonly<{
      type: "run.evidence-stored";
      evidence: string | null;
      sessions: number;
      unreadable: number;
    }>
  | Readonly<{
      type: "run.container-removed";
      container: string;
      gone: boolean;
    }>
  | Readonly<{ type: "run.output-collected"; files: number }>
  /** A code run's repositories, prepared before the container (spec 015). */
  | Readonly<{
      type: "run.repositories-prepared";
      repositories: number;
      conflicted: number;
    }>
  | Readonly<{
      type: "run.repository-pushed";
      service: string;
      branch: string;
      commit: string;
    }>
  | Readonly<{
      type: "run.repository-failed";
      service: string;
      phase: "prepare" | "commit" | "push" | "pull-request";
      reason: string;
    }>
  | Readonly<{
      type: "run.pull-request-ready";
      service: string;
      number: number;
      url: string;
      opened: boolean;
    }>
  | Readonly<{ type: "run.kept"; path: string }>
  /** The run folder could not be deleted after the result (spec 005, T068). */
  | Readonly<{ type: "run.folder-left"; folder: string }>
  | Readonly<{
      type: "run.finished";
      outcome: Decision["outcome"];
      diagnostic: Diagnostic | null;
    }>;

export type RunEvent = Readonly<{
  id: string;
  time: string;
  runId: string;
  attempt: number;
}> &
  EventBody;

export function runEvent(
  header: Readonly<{ id: string; time: string; run: RunRef }>,
  body: EventBody,
): RunEvent {
  return {
    id: header.id,
    time: header.time,
    runId: header.run.runId,
    attempt: header.run.attempt,
    ...body,
  };
}

/** One JSON object on one line, ending in a newline. */
export const eventLine = (event: RunEvent): string =>
  `${JSON.stringify(event)}\n`;
