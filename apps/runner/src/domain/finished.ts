import type { MainProblem } from "./provider.ts";

export type SessionState = "idle" | "busy" | "retry";

export type PendingRequest = Readonly<{
  kind: "permission" | "question";
  sessionId: string;
  requestId: string;
}>;

export type SessionView = Readonly<{
  id: string;
  parentId: string | null;
  state: SessionState;
}>;

export type Snapshot =
  | Readonly<{ complete: false }>
  | Readonly<{
      complete: true;
      mainId: string;
      mainError: boolean;
      sessions: readonly SessionView[];
      pending: readonly PendingRequest[];
      /** Items, such as a subagent's report, not yet delivered to a session of the run. */
      undelivered: number;
      /** Subagent jobs of the run still running. */
      runningJobs: number;
      /**
       * The main session's last failed model call since the resume message,
       * or since its start: what the provider signal is read from.
       */
      mainProblem: MainProblem | null;
    }>;

export const descendantsOf = (
  mainId: string,
  sessions: readonly SessionView[],
): readonly SessionView[] => {
  const walk = (ids: ReadonlySet<string>): ReadonlySet<string> => {
    const next = new Set([
      ...ids,
      ...sessions
        .filter((s) => s.parentId !== null && ids.has(s.parentId))
        .map((s) => s.id),
    ]);
    return next.size === ids.size ? next : walk(next);
  };
  const ids = walk(new Set([mainId]));
  return sessions.filter((s) => ids.has(s.id));
};

export function isFinished(snapshot: Snapshot): boolean {
  if (!snapshot.complete) return false;
  if (snapshot.mainError) return false;
  const run = descendantsOf(snapshot.mainId, snapshot.sessions);
  if (!run.some((s) => s.id === snapshot.mainId)) return false;
  if (run.some((s) => s.state !== "idle")) return false;
  if (snapshot.undelivered > 0 || snapshot.runningJobs > 0) return false;
  const runIds = new Set(run.map((s) => s.id));
  return !snapshot.pending.some((p) => runIds.has(p.sessionId));
}

export function mainFailed(snapshot: Snapshot): boolean {
  return snapshot.complete && snapshot.mainError;
}
