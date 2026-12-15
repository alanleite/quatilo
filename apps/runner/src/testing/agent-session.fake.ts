// An in-memory OpenCode server: a test scripts sessions, children, undelivered
// reports, running subagent jobs, pending requests, failures and models the
// provider fails, and reads what the Runner did.
import type {
  PendingRequest,
  SessionState,
  Snapshot,
} from "../domain/finished.ts";
import type { SendResult, Usage } from "../domain/observed.ts";
import type { MainProblem, ProviderError } from "../domain/provider.ts";
import type { AgentSession } from "../ports.ts";

/**
 * A model whose provider fails the session's calls: `fail` ends the session
 * failed with the error, `wait` keeps it running while OpenCode would wait
 * for a retry.
 */
export type FakeProviderFailure = Readonly<{
  error: ProviderError;
  mode: "fail" | "wait";
}>;

type FakeMessage = {
  id: string;
  role: string;
  text: string;
  /** On an `idle` or `retry` marker: the call's error, if it failed. */
  error?: ProviderError;
};

type FakeSession = {
  id: string;
  parentId: string | null;
  state: SessionState;
  agent: string | null;
  model: string | null;
  thinking: string | null;
  usage: Usage | null;
  messages: FakeMessage[];
  error: boolean;
  answersWithoutTokens: number;
  busyPolls: number;
  endless: boolean;
  /** Started by a skill's script, so it finishes on its own like a main session. */
  scripted: boolean;
};

/**
 * What the fake does when a send carries a skill: start child sessions with
 * these agents and models, and ask the person for a permission or a question,
 * which holds the session busy until it is refused.
 */
export type FakeSkillScript = Readonly<{
  children?: readonly Readonly<{ agent: string; model: string }>[];
  asks?: PendingRequest["kind"];
}>;

export type FakeAgentSession = Readonly<{
  session: AgentSession;
  addSession: (
    id: string,
    parentId: string | null,
    state: SessionState,
    extra?: Partial<
      Pick<
        FakeSession,
        "agent" | "model" | "usage" | "error" | "answersWithoutTokens"
      >
    >,
  ) => void;
  setState: (id: string, state: SessionState) => void;
  /** Fails the main session, with an error OpenCode classified, if given. */
  failMain: (id: string, error?: ProviderError) => void;
  addPending: (pending: PendingRequest) => void;
  setUndelivered: (count: number) => void;
  setRunningJobs: (count: number) => void;
  /** The next send fails; `arrived` says whether the message got through. */
  failNextSend: (arrivalUnknown: boolean, arrived: boolean) => void;
  /** The next resume fails like `failNextSend`. */
  failNextResume: (arrivalUnknown: boolean, arrived: boolean) => void;
  /** The next interrupt or switch is refused. */
  refuseNext: (call: "interrupt" | "switch") => void;
  /**
   * For this many snapshots after a resume, the session still shows what it
   * showed before it, as OpenCode does until the session starts again.
   */
  lagAfterResume: (polls: number) => void;
  /** Every call the Runner made to the server, in order, such as `switch:openrouter/x#low`. */
  calls: () => readonly string[];
  /** The `since` of every snapshot, in order. */
  sinces: () => readonly (string | null)[];
  /** The session's model and thinking now. */
  modelOf: (
    id: string,
  ) => Readonly<{ model: string | null; thinking: string | null }>;
  resumes: () => number;
  unreadable: (id: string) => void;
  unreachable: (value: boolean) => void;
  sends: () => number;
  refused: () => readonly PendingRequest[];
  stops: () => number;
  external: (
    connections: readonly ("connected" | "pending" | "unknown" | "failed")[],
    models: readonly ("ready" | "pending" | "failed")[],
  ) => void;
}>;

export function createFakeAgentSession(
  password = "fake-password-0000",
  scripts: Readonly<Record<string, FakeSkillScript>> = {},
  failures: Readonly<Record<string, FakeProviderFailure>> = {},
): FakeAgentSession {
  const sessions = new Map<string, FakeSession>();
  const pending: PendingRequest[] = [];
  const refusedList: PendingRequest[] = [];
  const unreadableIds = new Set<string>();
  let nextFailure: { arrivalUnknown: boolean; arrived: boolean } | null = null;
  let nextResumeFailure: { arrivalUnknown: boolean; arrived: boolean } | null =
    null;
  const refusing = new Set<"interrupt" | "switch">();
  const callLog: string[] = [];
  const sinceLog: (string | null)[] = [];
  let lag = 0;
  let lagLeft = 0;
  let resumeCount = 0;
  let down = false;
  let undelivered = 0;
  let runningJobs = 0;
  let sendCount = 0;
  let stopCount = 0;
  let connections: ("connected" | "pending" | "unknown" | "failed")[] = [];
  let models: ("ready" | "pending" | "failed")[] = [];

  const add = (
    id: string,
    parentId: string | null,
    state: SessionState,
    extra: Partial<FakeSession> = {},
  ) => {
    sessions.set(id, {
      id,
      parentId,
      state,
      agent: null,
      model: null,
      thinking: null,
      usage: null,
      messages: [],
      error: false,
      answersWithoutTokens: 0,
      busyPolls: 0,
      endless: false,
      scripted: false,
      ...extra,
    });
  };

  const runOf = (mainId: string): FakeSession[] => {
    const ids = new Set([mainId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const s of sessions.values())
        if (s.parentId !== null && ids.has(s.parentId) && !ids.has(s.id)) {
          ids.add(s.id);
          grew = true;
        }
    }
    return [...sessions.values()].filter((s) => ids.has(s.id));
  };

  const session: AgentSession = {
    ready: async (c) => !down && c.password === password,
    connectExternal: async (_c, provider) => {
      callLog.push(`connect:${provider}`);
      return connections.shift() ?? "connected";
    },
    externalModel: async (_c, model) => {
      callLog.push(`model:${model}`);
      return models.shift() ?? "ready";
    },
    create: async (c, input) => {
      if (down || c.password !== password) return "failed";
      callLog.push(`create:${input.model}#${input.thinking ?? ""}`);
      if (!sessions.has(input.sessionId))
        add(input.sessionId, null, "idle", {
          model: input.model,
          thinking: input.thinking ?? null,
          agent: "build",
        });
      return "created";
    },
    send: async (_c, input): Promise<SendResult> => {
      if (down) return { kind: "send-failed", arrivalUnknown: true };
      const s = sessions.get(input.sessionId);
      if (!s) return { kind: "send-failed", arrivalUnknown: false };
      sendCount += 1;
      callLog.push("send");
      const failure = nextFailure;
      nextFailure = null;
      if (failure && !failure.arrived)
        return { kind: "send-failed", arrivalUnknown: failure.arrivalUnknown };
      if (!s.messages.some((m) => m.id === input.messageId)) {
        s.messages.push({
          id: input.messageId,
          role: "user",
          text: input.instructions,
        });
        s.state = "busy";
        s.endless = input.skill === "wait";
        s.busyPolls = 2;
        const script = scripts[input.skill];
        (script?.children ?? []).forEach((child, i) => {
          add(`${s.id}-child-${i + 1}`, s.id, "busy", {
            agent: child.agent,
            model: child.model,
            busyPolls: 3,
            scripted: true,
            messages: [
              { id: `${s.id}-child-${i + 1}-prompt`, role: "user", text: "" },
            ],
          });
        });
        if (script?.asks)
          pending.push({
            kind: script.asks,
            sessionId: s.id,
            requestId: `${s.id}-${script.asks}`,
          });
      }
      if (failure)
        return { kind: "send-failed", arrivalUnknown: failure.arrivalUnknown };
      return { kind: "sent" };
    },
    arrival: async (_c, sessionId, messageId) => {
      if (down) return "unknown";
      const s = sessions.get(sessionId);
      if (!s) return "unknown";
      return s.messages.some((m) => m.id === messageId)
        ? "arrived"
        : "not-arrived";
    },
    snapshot: async (_c, mainId, since): Promise<Snapshot> => {
      if (down || !sessions.has(mainId)) return { complete: false };
      sinceLog.push(since);
      const lagging = lagLeft > 0;
      if (lagging) lagLeft -= 1;
      for (const s of lagging ? [] : runOf(mainId))
        if (
          s.state === "busy" &&
          !s.endless &&
          s.busyPolls > 0 &&
          !pending.some((p) => p.sessionId === s.id)
        ) {
          s.busyPolls -= 1;
          const failure =
            s.parentId === null && s.model !== null
              ? failures[s.model]
              : undefined;
          if (s.busyPolls === 0 && failure?.mode === "fail") {
            s.state = "idle";
            s.error = true;
            s.messages.push({
              id: `${s.id}-idle-${s.messages.length}`,
              role: "idle",
              text: "",
              error: failure.error,
            });
          } else if (s.busyPolls === 0 && failure?.mode === "wait") {
            s.endless = true;
            s.messages.push({
              id: `${s.id}-retry-${s.messages.length}`,
              role: "retry",
              text: "",
              error: failure.error,
            });
          } else if (s.busyPolls === 0 && (s.parentId === null || s.scripted)) {
            s.state = "idle";
            s.messages.push({
              id: `${s.id}-answer`,
              role: "assistant",
              text: "done",
            });
            s.usage = s.usage ?? { inputTokens: 100, outputTokens: 10 };
          }
        }
      const run = runOf(mainId);
      const ids = new Set(run.map((s) => s.id));
      const main = sessions.get(mainId);
      const messages = main?.messages ?? [];
      const sinceAt =
        since === null ? -1 : messages.findIndex((m) => m.id === since);
      const after = messages.slice(sinceAt + 1);
      const marker = after.findLast(
        (m) => m.role === "idle" || m.role === "retry",
      );
      // Since the resume message, the session is running until it records
      // an end of its own, as the adapter reads OpenCode: here its answer or
      // a failure.
      const startedAgain =
        since === null ||
        after.some((m) => m.role === "idle" || m.role === "assistant");
      const mainProblem: MainProblem | null =
        marker?.error === undefined
          ? null
          : {
              error: marker.error,
              waiting: marker.role === "retry" && main?.state === "busy",
            };
      return {
        complete: true,
        mainId,
        mainError:
          main?.error === true && main.state === "idle" && startedAgain,
        sessions: run.map((s) => ({
          id: s.id,
          parentId: s.parentId,
          state: s.id === mainId && !startedAgain ? "busy" : s.state,
        })),
        mainProblem,
        pending: pending.filter((p) => ids.has(p.sessionId)),
        undelivered,
        runningJobs,
      };
    },
    refuse: async (_c, request) => {
      if (down) return "failed";
      const at = pending.findIndex((p) => p.requestId === request.requestId);
      if (at < 0) return "failed";
      pending.splice(at, 1);
      refusedList.push(request);
      return "refused";
    },
    stopAll: async (_c, mainId) => {
      if (down || !sessions.has(mainId)) return "failed";
      stopCount += 1;
      for (const s of runOf(mainId)) {
        s.state = "idle";
        s.endless = false;
      }
      runningJobs = 0;
      return "stopped";
    },
    interrupt: async (_c, sessionId) => {
      const s = sessions.get(sessionId);
      callLog.push("interrupt");
      if (down || !s || refusing.delete("interrupt")) return "failed";
      s.state = "idle";
      s.endless = false;
      s.messages.push({
        id: `${s.id}-idle-${s.messages.length}`,
        role: "idle",
        text: "",
        error: {
          type: "aborted",
          status: null,
          message: "interrupted",
          retryAfterMs: null,
        },
      });
      return "interrupted";
    },
    switchModel: async (_c, sessionId, model) => {
      const s = sessions.get(sessionId);
      callLog.push(`switch:${model.model}#${model.thinking ?? ""}`);
      if (down || !s || refusing.delete("switch")) return "failed";
      s.model = model.model;
      s.thinking = model.thinking ?? null;
      s.messages.push({
        id: `${s.id}-switched-${s.messages.length}`,
        role: "model-switched",
        text: model.model,
      });
      return "switched";
    },
    resume: async (_c, input): Promise<SendResult> => {
      if (down) return { kind: "send-failed", arrivalUnknown: true };
      const s = sessions.get(input.sessionId);
      if (!s) return { kind: "send-failed", arrivalUnknown: false };
      resumeCount += 1;
      callLog.push("resume");
      const failure = nextResumeFailure;
      nextResumeFailure = null;
      if (failure && !failure.arrived)
        return { kind: "send-failed", arrivalUnknown: failure.arrivalUnknown };
      if (!s.messages.some((m) => m.id === input.messageId)) {
        s.messages.push({
          id: input.messageId,
          role: "synthetic",
          text: input.text,
        });
        s.error = false;
        s.state = "busy";
        s.endless = false;
        s.busyPolls = 2;
        lagLeft = lag;
      }
      if (failure)
        return { kind: "send-failed", arrivalUnknown: failure.arrivalUnknown };
      return { kind: "sent" };
    },
    runSessions: async (_c, mainId) => {
      if (down || !sessions.has(mainId)) return "unknown";
      return runOf(mainId).map((s) => s.id);
    },
    read: async (_c, sessionId) => {
      const s = sessions.get(sessionId);
      if (down || !s || unreadableIds.has(sessionId)) return "unreadable";
      return {
        id: s.id,
        parentId: s.parentId,
        agent: s.agent,
        model: s.model,
        usage: s.usage,
        failed: s.error,
        answersWithoutTokens: s.answersWithoutTokens,
        messages: s.messages.map((m) => ({ ...m })),
      };
    },
  };

  return {
    session,
    addSession: (id, parentId, state, extra = {}) =>
      add(id, parentId, state, extra),
    setState: (id, state) => {
      const s = sessions.get(id);
      if (s) s.state = state;
    },
    failMain: (id, error) => {
      const s = sessions.get(id);
      if (s) {
        s.error = true;
        s.state = "idle";
        s.endless = false;
        s.messages.push({
          id: `${s.id}-idle-${s.messages.length}`,
          role: "idle",
          text: "",
          ...(error === undefined ? {} : { error }),
        });
      }
    },
    addPending: (request) => {
      pending.push(request);
    },
    setUndelivered: (count) => {
      undelivered = count;
    },
    setRunningJobs: (count) => {
      runningJobs = count;
    },
    failNextSend: (arrivalUnknown, arrived) => {
      nextFailure = { arrivalUnknown, arrived };
    },
    failNextResume: (arrivalUnknown, arrived) => {
      nextResumeFailure = { arrivalUnknown, arrived };
    },
    refuseNext: (call) => {
      refusing.add(call);
    },
    lagAfterResume: (polls) => {
      lag = polls;
    },
    calls: () => [...callLog],
    sinces: () => [...sinceLog],
    modelOf: (id) => ({
      model: sessions.get(id)?.model ?? null,
      thinking: sessions.get(id)?.thinking ?? null,
    }),
    resumes: () => resumeCount,
    unreadable: (id) => {
      unreadableIds.add(id);
    },
    unreachable: (value) => {
      down = value;
    },
    sends: () => sendCount,
    refused: () => [...refusedList],
    stops: () => stopCount,
    external: (nextConnections, nextModels) => {
      connections = [...nextConnections];
      models = [...nextModels];
    },
  };
}
