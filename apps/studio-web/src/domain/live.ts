// Whether the page still hears the artifact's updates stream. A stream whose
// connection dies without an error stays open forever, so the page trusts only
// what it hears: Studio sends a comment line at least every 15 seconds while
// nothing changes, and silence past `staleAfterMs` makes the page say so and
// open a new stream. Times are the page's own clock.

/** Studio's keep-alive while nothing changes. */
export const keepAliveMs = 15_000;
/** Silence after which the page no longer calls itself live. */
export const staleAfterMs = 3 * keepAliveMs;
/** The longest wait between two attempts to open a stream. */
export const maxRetryMs = 30_000;

export type LivePhase = "connecting" | "live" | "stale" | "lost";

export type Live = Readonly<{
  phase: LivePhase;
  since: number;
  lastMessageAt: number | null;
  retries: number;
  retryAt: number | null;
}>;

export type LiveEvent =
  | Readonly<{ kind: "open" }>
  | Readonly<{ kind: "message" }>
  /** The stream ended or failed; the page opens a new one at `retryAt`. */
  | Readonly<{ kind: "closed" }>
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

/** The next state after an event, and whether to open a new stream now. */
export function liveStep(live: Live, event: LiveEvent, now: number): LiveStep {
  switch (event.kind) {
    case "open":
    case "message":
      return {
        live: {
          phase: "live",
          since: live.phase === "live" ? live.since : now,
          lastMessageAt: now,
          retries: 0,
          retryAt: null,
        },
        reconnect: false,
      };
    case "closed": {
      const retries = live.retries + 1;
      return {
        live: {
          ...live,
          phase: "lost",
          since: live.phase === "lost" ? live.since : now,
          retries,
          retryAt: now + retryWait(retries),
        },
        reconnect: false,
      };
    }
    case "tick": {
      if (live.phase === "live")
        return now - (live.lastMessageAt ?? live.since) > staleAfterMs
          ? {
              live: { ...live, phase: "stale", since: now, retryAt: null },
              reconnect: true,
            }
          : { live, reconnect: false };
      if (live.retryAt !== null)
        return now >= live.retryAt
          ? {
              live: { ...live, phase: "connecting", since: now, retryAt: null },
              reconnect: true,
            }
          : { live, reconnect: false };
      return now - live.since > staleAfterMs
        ? {
            live: {
              ...live,
              phase: "connecting",
              since: now,
              retries: live.retries + 1,
            },
            reconnect: true,
          }
        : { live, reconnect: false };
    }
  }
}

const ago = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};

/** What the live indicator says, and in which tone. */
export function liveLabel(
  live: Live,
  now: number,
): Readonly<{ tone: "ok" | "warn" | "bad"; text: string }> {
  if (live.phase === "live") return { tone: "ok", text: "Live" };
  if (live.lastMessageAt === null)
    return live.phase === "lost"
      ? { tone: "bad", text: "No connection · trying again" }
      : { tone: "warn", text: "Connecting…" };
  const silent = `No updates for ${ago(now - live.lastMessageAt)}`;
  return live.phase === "lost"
    ? { tone: "bad", text: `${silent} · no connection, trying again` }
    : { tone: "warn", text: `${silent} · reconnecting` };
}
