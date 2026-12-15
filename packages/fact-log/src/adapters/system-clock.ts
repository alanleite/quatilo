import type { Clock } from "../ports.ts";

/** The real clock. */
export const systemClock: Clock = {
  sleep: (ms, cancel) =>
    new Promise<void>((resolve) => {
      if (cancel.aborted) return resolve();
      const done = () => {
        clearTimeout(timer);
        cancel.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      cancel.addEventListener("abort", done);
    }),
};
