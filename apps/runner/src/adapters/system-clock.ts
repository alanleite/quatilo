// The system clock: the machine's time and real timers.
import type { Clock } from "../ports.ts";

export const systemClock: Clock = {
  now: () => {
    const epochMs = Date.now();
    return { iso: new Date(epochMs).toISOString(), epochMs };
  },
  sleep: (ms, cancel) =>
    new Promise<void>((resolve) => {
      if (cancel.aborted) return resolve();
      const done = () => {
        clearTimeout(timer);
        cancel.removeEventListener("abort", done);
        resolve();
      };
      // Timers may fire a millisecond early; ask for one more.
      const timer = setTimeout(done, ms > 0 ? ms + 1 : 0);
      cancel.addEventListener("abort", done);
    }),
};
