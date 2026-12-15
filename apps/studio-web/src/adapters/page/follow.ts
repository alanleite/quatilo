// Follows an updates stream, an artifact's or the collection's, with the live
// state (src/domain/live.ts):
// reads again each time the stream opens and on each change, so nothing made
// while it was closed is missed, and opens a new stream when the live state
// asks, after silence or a closed stream.
import {
  type ApiRefusal,
  isApiRefusal,
  type UpdateEvent,
} from "../../domain/api.ts";
import {
  type Live,
  type LiveEvent,
  liveStart,
  liveStep,
} from "../../domain/live.ts";

export type FollowDeps = Readonly<{
  /** Opens the stream to follow, such as `api.updates` of one artifact or `api.listUpdates`. */
  stream: (signal: AbortSignal) => AsyncIterable<UpdateEvent | ApiRefusal>;
  now: () => number;
  /** Waits about `ms`; resolves early when `signal` aborts. */
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Read what the page shows again. */
  read: () => void;
  live: (live: Live) => void;
}>;

export const tickMs = 1000;

export async function followUpdates(
  deps: FollowDeps,
  signal: AbortSignal,
): Promise<void> {
  let live = liveStart(deps.now());
  deps.live(live);
  const apply = (event: LiveEvent): boolean => {
    const next = liveStep(live, event, deps.now());
    if (next.live !== live) {
      live = next.live;
      deps.live(live);
    }
    return next.reconnect;
  };
  while (!signal.aborted) {
    const stream = new AbortController();
    const stop = () => stream.abort();
    signal.addEventListener("abort", stop);
    const reading = (async () => {
      try {
        for await (const event of deps.stream(stream.signal)) {
          if (isApiRefusal(event)) break;
          apply(event === "open" ? { kind: "open" } : { kind: "message" });
          if (event === "open" || event === "changed") deps.read();
        }
      } catch {}
      if (!stream.signal.aborted) apply({ kind: "closed" });
    })();
    for (;;) {
      await deps.sleep(tickMs, signal);
      if (signal.aborted || apply({ kind: "tick" })) break;
    }
    stream.abort();
    signal.removeEventListener("abort", stop);
    await reading;
  }
}
