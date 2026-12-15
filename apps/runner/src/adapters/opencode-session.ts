// OpenCode's server over HTTP: the V2 routes of OpenCode 2.4.5 that the proof
// of concept used (specs/004-runner/poc-report.md), with Basic authentication
// as `opencode` and the run's password.
import type {
  PendingRequest,
  SessionView,
  Snapshot,
} from "../domain/finished.ts";
import {
  allPages,
  type Connection,
  type ListPage,
  type SessionRecord,
  type Usage,
} from "../domain/observed.ts";
import type {
  MainProblem,
  ModelRef,
  ProviderError,
} from "../domain/provider.ts";
import {
  after,
  mainFailedSince,
  type RecentMessage,
  recentWindow,
  type StructuredError,
} from "../domain/recent.ts";
import type { AgentSession } from "../ports.ts";

const requestTimeoutMs = 15_000;

/** OpenCode is ready when its agents read the same twice this far apart (spec 012, FR-005). */
const readyStableMs = 200;

type Reply = Readonly<{ status: number; body: unknown }> | "unreachable";

const call = async (
  connection: Connection,
  path: string,
  init: RequestInit = {},
): Promise<Reply> => {
  try {
    const response = await fetch(`${connection.endpoint}${path}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        authorization: `Basic ${btoa(`opencode:${connection.password}`)}`,
      },
      signal: init.signal
        ? AbortSignal.any([init.signal, AbortSignal.timeout(requestTimeoutMs)])
        : AbortSignal.timeout(requestTimeoutMs),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: text === "" ? null : JSON.parse(text),
    };
  } catch {
    return "unreachable";
  }
};

const ok = (
  reply: Reply,
): reply is Readonly<{ status: number; body: unknown }> =>
  reply !== "unreachable" && reply.status >= 200 && reply.status < 300;

const data = <T>(reply: Readonly<{ body: unknown }>): T =>
  (reply.body as { data: T }).data;

type TokenInfo = {
  input?: number;
  output?: number;
  reasoning?: number;
  cache?: { read?: number; write?: number };
};
type SessionInfo = {
  id: string;
  parentID?: string;
  agent?: string;
  model?: { id: string; providerID: string };
  tokens?: TokenInfo;
  outcome?: "succeeded" | "failed" | "interrupted";
};

/** OpenCode's model reference, the thinking as its variant. */
const modelRef = (model: ModelRef) => {
  const at = model.model.indexOf("/");
  return {
    providerID: model.model.slice(0, at),
    id: model.model.slice(at + 1),
    ...(model.thinking === undefined ? {} : { variant: model.thinking }),
  };
};

const providerError = (
  error: StructuredError | undefined,
): ProviderError | null =>
  error === undefined || typeof error.type !== "string"
    ? null
    : {
        type: error.type,
        // An HTTP status, or none: OpenCode may record 0 for a broken connection.
        status:
          typeof error.status === "number" &&
          Number.isInteger(error.status) &&
          error.status >= 100 &&
          error.status <= 599
            ? error.status
            : null,
        message: typeof error.message === "string" ? error.message : "",
        retryAfterMs:
          typeof error.retryAfterMs === "number" ? error.retryAfterMs : null,
      };

/**
 * The main session's last failed model call among its recent messages: a
 * waiting retry while it runs, or the error it failed with.
 */
const problemOf = (
  recent: readonly RecentMessage[],
  running: boolean,
): MainProblem | null => {
  const last = recent.find((m) => m.type === "assistant" || m.type === "idle");
  if (last === undefined) return null;
  if (last.type === "assistant" && last.error === undefined && running) {
    const error = providerError(last.retry?.error);
    return error === null ? null : { error, waiting: true };
  }
  if (running) return null;
  const failed =
    last.type === "idle"
      ? last.outcome === "failed"
        ? last.error
        : undefined
      : last.error;
  const error = providerError(failed);
  if (error === null) return null;
  // The idle message may lack the status the failed call recorded.
  const call = providerError(
    recent.find((m) => m.type === "assistant" && m.error !== undefined)?.error,
  );
  return {
    error:
      call !== null && call.type === error.type
        ? {
            ...error,
            status: error.status ?? call.status,
            retryAfterMs: error.retryAfterMs ?? call.retryAfterMs,
          }
        : error,
    waiting: false,
  };
};

const usageOf = (tokens: TokenInfo | undefined): Usage | null => {
  if (
    !tokens ||
    typeof tokens.input !== "number" ||
    typeof tokens.output !== "number"
  )
    return null;
  return {
    inputTokens:
      tokens.input + (tokens.cache?.read ?? 0) + (tokens.cache?.write ?? 0),
    outputTokens: tokens.output + (tokens.reasoning ?? 0),
  };
};

/** Assistant messages without input and output token counts (poc-report.md decision 7). */
const answersWithoutTokens = (messages: readonly unknown[]): number =>
  messages.filter((m) => {
    const message = m as { type?: unknown; tokens?: TokenInfo };
    return message.type === "assistant" && usageOf(message.tokens) === null;
  }).length;

const agentIds = async (connection: Connection): Promise<string | null> => {
  const r = await call(connection, "/api/agent");
  if (!ok(r)) return null;
  return data<{ id: string }[]>(r)
    .map((a) => a.id)
    .toSorted()
    .join(",");
};

/** One page of a list, by its path and the query of the first page. */
const listPage =
  <T>(connection: Connection, path: string, first: string) =>
  async (cursor: string | null): Promise<ListPage<T> | "failed"> => {
    const query =
      cursor === null ? first : `cursor=${encodeURIComponent(cursor)}`;
    const r = await call(connection, `${path}?limit=200&${query}`);
    return ok(r) ? (r.body as ListPage<T>) : "failed";
  };

/** Every message of a session, oldest first, following the pages' cursors. */
const allMessages = async (
  connection: Connection,
  sessionId: string,
): Promise<readonly unknown[] | "unreadable"> => {
  const all = await allPages(
    listPage<unknown>(
      connection,
      `/api/session/${sessionId}/message`,
      "order=asc",
    ),
  );
  return all === "failed" ? "unreadable" : all;
};

/** Every child of a session, following the pages' cursors. */
const childrenOf = (
  connection: Connection,
  parentId: string,
): Promise<readonly SessionInfo[] | "failed"> =>
  allPages(
    listPage<SessionInfo>(
      connection,
      "/api/session",
      `parentID=${encodeURIComponent(parentId)}`,
    ),
  );

export function createOpenCodeSession(): AgentSession {
  const runSessions = async (
    connection: Connection,
    mainId: string,
  ): Promise<readonly SessionInfo[] | "unknown"> => {
    const main = await call(connection, `/api/session/${mainId}`);
    if (!ok(main)) return "unknown";
    const walk = async (
      ids: readonly string[],
      found: readonly SessionInfo[],
    ): Promise<readonly SessionInfo[] | "unknown"> => {
      if (ids.length === 0) return found;
      const batches = await Promise.all(
        ids.map((id) => childrenOf(connection, id)),
      );
      const children: SessionInfo[] = [];
      for (const batch of batches) {
        if (batch === "failed") return "unknown";
        children.push(...batch);
      }
      return walk(
        children.map((c) => c.id),
        [...found, ...children],
      );
    };
    return walk([mainId], [data<SessionInfo>(main)]);
  };

  return {
    async ready(connection) {
      const first = await agentIds(connection);
      if (first === null) return false;
      await Bun.sleep(readyStableMs);
      return (await agentIds(connection)) === first;
    },

    async connectExternal(connection, provider, timeoutMs, signal) {
      const r = await call(
        connection,
        `/api/integration/${encodeURIComponent(provider)}/connect/external`,
        {
          method: "POST",
          body: JSON.stringify({ methodID: "claude-login" }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
        },
      );
      if (r === "unreachable") return "unknown";
      if (r.status >= 200 && r.status < 300) return "connected";
      if (r.status === 409 || r.status >= 500) return "unknown";
      return r.status === 404 ? "pending" : "failed";
    },

    async externalModel(connection, model, timeoutMs, signal) {
      const r = await call(connection, "/api/model", {
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      });
      if (!ok(r)) return "pending";
      const entries = (r.body as { data?: unknown } | null)?.data;
      if (!Array.isArray(entries)) return "pending";
      return entries.some(
        (entry) =>
          typeof entry === "object" &&
          entry !== null &&
          `${entry.providerID}/${entry.id}` === model,
      )
        ? "ready"
        : "pending";
    },

    async create(connection, input) {
      const r = await call(connection, "/api/session", {
        method: "POST",
        body: JSON.stringify({
          id: input.sessionId,
          model: modelRef(input),
        }),
      });
      return ok(r) ? "created" : "failed";
    },

    async send(connection, input) {
      const r = await call(
        connection,
        `/api/session/${input.sessionId}/prompt`,
        {
          method: "POST",
          body: JSON.stringify({
            id: input.messageId,
            text: input.instructions,
            skills: [{ id: input.skill }],
          }),
        },
      );
      if (r === "unreachable")
        return { kind: "send-failed", arrivalUnknown: true };
      if (r.status >= 200 && r.status < 300) return { kind: "sent" };
      return { kind: "send-failed", arrivalUnknown: r.status >= 500 };
    },

    async arrival(connection, sessionId, messageId) {
      const r = await call(
        connection,
        `/api/session/${sessionId}/message/${messageId}`,
      );
      if (r === "unreachable") return "unknown";
      if (r.status >= 200 && r.status < 300) return "arrived";
      if (r.status === 404) {
        const inbox = await call(connection, `/api/session/${sessionId}/inbox`);
        if (!ok(inbox)) return "unknown";
        return data<{ id: string }[]>(inbox).some((i) => i.id === messageId)
          ? "arrived"
          : "not-arrived";
      }
      return "unknown";
    },

    async snapshot(connection, mainId, since): Promise<Snapshot> {
      const sessions = await runSessions(connection, mainId);
      if (sessions === "unknown") return { complete: false };
      const ids = new Set(sessions.map((s) => s.id));
      const [active, jobs, permissions, forms, recent, ...inboxes] =
        await Promise.all([
          call(connection, "/api/session/active"),
          call(
            connection,
            `/api/experimental/job?sessionID=${mainId}&descendants=true&kind=subagent&status=running`,
          ),
          call(connection, "/api/permission/request"),
          call(connection, "/api/form"),
          call(
            connection,
            `/api/session/${mainId}/message?limit=${recentWindow}&order=desc`,
          ),
          ...sessions.map((s) =>
            call(connection, `/api/session/${s.id}/inbox`),
          ),
        ]);
      if (
        !ok(active) ||
        !ok(jobs) ||
        !ok(permissions) ||
        !ok(forms) ||
        !ok(recent) ||
        !inboxes.every(ok)
      )
        return { complete: false };
      const running = data<Record<string, unknown>>(active);
      const newest = data<RecentMessage[]>(recent);
      let recentSince = after(newest, since);
      if (
        since !== null &&
        newest.length >= recentWindow &&
        !newest.some((m) => m.id === since)
      ) {
        const history = await allMessages(connection, mainId);
        if (history === "unreadable") return { complete: false };
        recentSince = after(
          [...(history as RecentMessage[])].reverse(),
          since,
        ).slice(0, recentWindow);
      }
      // After the resume message, the main session runs until it records an
      // end of its own: what it showed before is not its state.
      const startedAgain =
        since === null || recentSince.some((m) => m.type === "idle");
      const mainRunning = mainId in running || !startedAgain;
      const views: SessionView[] = sessions.map((s) => ({
        id: s.id,
        parentId: s.parentID ?? null,
        state: (s.id === mainId ? mainRunning : s.id in running)
          ? "busy"
          : "idle",
      }));
      const pending: PendingRequest[] = [
        ...data<{ id: string; sessionID: string }[]>(permissions)
          .filter((p) => ids.has(p.sessionID))
          .map((p) => ({
            kind: "permission" as const,
            sessionId: p.sessionID,
            requestId: p.id,
          })),
        ...data<{ id: string; sessionID: string }[]>(forms)
          .filter((q) => ids.has(q.sessionID))
          .map((q) => ({
            kind: "question" as const,
            sessionId: q.sessionID,
            requestId: q.id,
          })),
      ];
      const main = sessions[0];
      return {
        complete: true,
        mainId,
        mainError:
          !mainRunning && mainFailedSince(recentSince, since, main?.outcome),
        sessions: views,
        pending,
        undelivered: inboxes.reduce((n, r) => n + data<unknown[]>(r).length, 0),
        runningJobs: data<unknown[]>(jobs).length,
        mainProblem: problemOf(recentSince, mainRunning),
      };
    },

    async interrupt(connection, sessionId) {
      const r = await call(
        connection,
        `/api/session/${sessionId}/interrupt?resume=false`,
        { method: "POST" },
      );
      return ok(r) ? "interrupted" : "failed";
    },

    async switchModel(connection, sessionId, model) {
      const r = await call(connection, `/api/session/${sessionId}/model`, {
        method: "POST",
        body: JSON.stringify({ model: modelRef(model) }),
      });
      return ok(r) ? "switched" : "failed";
    },

    async resume(connection, input) {
      const r = await call(
        connection,
        `/api/session/${input.sessionId}/synthetic`,
        {
          method: "POST",
          body: JSON.stringify({
            id: input.messageId,
            text: input.text,
            description: "fallback",
          }),
        },
      );
      if (r === "unreachable")
        return { kind: "send-failed", arrivalUnknown: true };
      if (r.status >= 200 && r.status < 300) return { kind: "sent" };
      return { kind: "send-failed", arrivalUnknown: r.status >= 500 };
    },

    async refuse(connection, pending) {
      const r =
        pending.kind === "permission"
          ? await call(
              connection,
              `/api/session/${pending.sessionId}/permission/${pending.requestId}/reply`,
              { method: "POST", body: JSON.stringify({ decision: "reject" }) },
            )
          : await call(
              connection,
              `/api/session/${pending.sessionId}/form/${pending.requestId}`,
              {
                method: "DELETE",
              },
            );
      return ok(r) ? "refused" : "failed";
    },

    async stopAll(connection, mainId) {
      const sessions = await runSessions(connection, mainId);
      if (sessions === "unknown") return "failed";
      const results = await Promise.all(
        sessions.map((s) =>
          call(connection, `/api/session/${s.id}/interrupt?resume=false`, {
            method: "POST",
          }),
        ),
      );
      return results.every(ok) ? "stopped" : "failed";
    },

    async runSessions(connection, mainId) {
      const sessions = await runSessions(connection, mainId);
      return sessions === "unknown" ? "unknown" : sessions.map((s) => s.id);
    },

    async read(connection, sessionId): Promise<SessionRecord | "unreadable"> {
      const session = await call(connection, `/api/session/${sessionId}`);
      if (!ok(session)) return "unreadable";
      const messages = await allMessages(connection, sessionId);
      if (messages === "unreadable") return "unreadable";
      const info = data<SessionInfo>(session);
      return {
        id: info.id,
        parentId: info.parentID ?? null,
        agent: info.agent ?? null,
        model: info.model ? `${info.model.providerID}/${info.model.id}` : null,
        usage: usageOf(info.tokens),
        failed: info.outcome === "failed",
        answersWithoutTokens: answersWithoutTokens(messages),
        messages,
      };
    },
  };
}
