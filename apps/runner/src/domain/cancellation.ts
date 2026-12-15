// A run's cancellation, an input of the run like the request (research R9):
// `src/main.ts` builds it from SIGINT and SIGTERM, tests from a controller.

export type Cancellation = Readonly<{
  /** Whether a cancel has arrived. */
  requested: () => boolean;
  /** Resolves when a cancel arrives; never rejects. */
  wait: Promise<void>;
  /** Aborts when a cancel arrives, to end a sleep or a wait at once. */
  signal: AbortSignal;
}>;

export function cancellationFrom(signal: AbortSignal): Cancellation {
  return {
    requested: () => signal.aborted,
    wait: signal.aborted
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          signal.addEventListener("abort", () => resolve(), { once: true });
        }),
    signal,
  };
}
