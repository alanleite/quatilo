// Follows an artifact while a screen shows it: reads again on each signal and
// shows the live state in the shell.
import { useEffect, useRef } from "react";
import { followUpdates } from "./follow.ts";
import { useStudio } from "./studio.tsx";

/** Waits `ms`, or less when `signal` aborts; leaves no listener behind. */
export const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const stop = () => {
      clearTimeout(timer);
      done();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      done();
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });

/** Follows the artifact collection while a list shows: reads again on each signal. */
export function useFollowList(read: () => void) {
  const { api, session, setLive, now } = useStudio();
  const latest = useRef(read);
  latest.current = read;
  useEffect(() => {
    const abort = new AbortController();
    void followUpdates(
      {
        stream: (signal) => api.listUpdates(session.token, signal),
        now,
        sleep,
        read: () => latest.current(),
        live: setLive,
      },
      abort.signal,
    );
    return () => {
      abort.abort();
      setLive(null);
    };
  }, [api, session.token, setLive, now]);
}

export function useFollow(artifact: string | null, read: () => void) {
  const { api, session, setLive, now } = useStudio();
  const latest = useRef(read);
  latest.current = read;
  useEffect(() => {
    if (artifact === null) return;
    const abort = new AbortController();
    void followUpdates(
      {
        stream: (signal) => api.updates(session.token, artifact, signal),
        now,
        sleep,
        read: () => latest.current(),
        live: setLive,
      },
      abort.signal,
    );
    return () => {
      abort.abort();
      setLive(null);
    };
  }, [api, session.token, artifact, setLive, now]);
}
