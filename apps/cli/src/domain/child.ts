// A long-running child process, as the Processes port gives it.
export type Child = Readonly<{
  /** Resolves with the exit code. */
  exited: Promise<number>;
  /** Sends SIGTERM and waits for the exit. */
  stop: () => Promise<number>;
}>;
