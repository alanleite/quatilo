// Whether the page is still receiving the board. An EventSource whose
// connection dies without an error stays "open" forever, so the page trusts
// only what it hears: a board or a heartbeat at least every `heartbeatMs`.
// Silence past `staleAfterMs` makes the page say so and open a new stream,
// which sends the whole board first. Times are the page's own clock.

/** How often the server sends a heartbeat while nothing changes. */
export const heartbeatMs = 5000;
/** Silence after which the page no longer calls itself live. */
export const staleAfterMs = 3 * heartbeatMs;
/** The longest wait between two attempts to open a stream. */
export const maxRetryMs = 30_000;

export type LivePhase = "connecting" | "live" | "stale" | "lost";

export type Live = Readonly<{
  phase: LivePhase;
  /** When the current phase began. */
  since: number;
  /** When the page last heard the server, or null before the first time. */
  lastMessageAt: number | null;
  /** Attempts since the page was last live. */
  retries: number;
  /** When to open a new stream, when the browser will not retry by itself. */
  retryAt: number | null;
}>;

export type LiveEvent =
  | Readonly<{ kind: "open" }>
  | Readonly<{ kind: "message" }>
  /** `closed`: the browser gave up on this stream and will not retry it. */
  | Readonly<{ kind: "error"; closed: boolean }>
  | Readonly<{ kind: "tick" }>;

export type LiveStep = Readonly<{ live: Live; reconnect: boolean }>;

export const liveStart = (now: number): Live => ({
  phase: "connecting",
  since: now,
  lastMessageAt: null,
  retries: 0,
  retryAt: null,
});

/** 1 s, 2 s, 4 s… up to `maxRetryMs`. */
export const retryWait = (retries: number): number =>
  Math.min(maxRetryMs, 1000 * 2 ** Math.max(0, retries - 1));

const heard = (live: Live, now: number): Live => ({
  phase: "live",
  since: live.phase === "live" ? live.since : now,
  lastMessageAt: now,
  retries: 0,
  retryAt: null,
});

const reopen = (live: Live, now: number, phase: LivePhase): LiveStep => ({
  live: {
    ...live,
    phase,
    since: now,
    retries: live.retries + 1,
    retryAt: null,
  },
  reconnect: true,
});

/** The next state after an event, and whether to open a new stream now. */
export function liveStep(live: Live, event: LiveEvent, now: number): LiveStep {
  switch (event.kind) {
    case "open":
    case "message":
      return { live: heard(live, now), reconnect: false };
    case "error": {
      const retries = event.closed ? live.retries + 1 : live.retries;
      return {
        live: {
          ...live,
          phase: "lost",
          since: live.phase === "lost" ? live.since : now,
          retries,
          retryAt: event.closed ? now + retryWait(retries) : null,
        },
        reconnect: false,
      };
    }
    case "tick": {
      if (live.phase === "live")
        return now - (live.lastMessageAt ?? live.since) > staleAfterMs
          ? reopen(live, now, "stale")
          : { live, reconnect: false };
      if (live.retryAt !== null)
        return now >= live.retryAt
          ? reopen({ ...live, retries: live.retries - 1 }, now, "connecting")
          : { live, reconnect: false };
      return now - live.since > staleAfterMs
        ? reopen(live, now, "connecting")
        : { live, reconnect: false };
    }
  }
}

/** The page's time up to which the board is known: now while live, else the last time it heard the server. */
export const knownUntil = (live: Live, now: number): number =>
  live.phase === "live" ? now : (live.lastMessageAt ?? now);

const ago = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};

/** What the live indicator says, and in which tone. */
export function liveLabel(
  live: Live,
  now: number,
): Readonly<{ tone: "ok" | "warn" | "bad"; text: string }> {
  if (live.phase === "live") return { tone: "ok", text: "live" };
  if (live.lastMessageAt === null)
    return live.phase === "lost"
      ? { tone: "bad", text: "no connection · trying again" }
      : { tone: "warn", text: "connecting…" };
  const silent = `no updates for ${ago(now - live.lastMessageAt)}`;
  return live.phase === "lost"
    ? { tone: "bad", text: `${silent} · no connection, trying again` }
    : { tone: "warn", text: `${silent} · reconnecting` };
}
