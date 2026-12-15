export type RunRef = Readonly<{ runId: string; attempt: number }>;

export const runName = (run: RunRef): string => `${run.runId}-${run.attempt}`;

export const containerName = (run: RunRef): string =>
  `quatilo-run-${runName(run)}`;

/** A UUID's 32 hexadecimal characters, without dashes. */
const hexOf = (uuid: string): string => uuid.replaceAll("-", "").toLowerCase();

/** The main session's id, chosen by the Runner from a new UUID (poc-report.md decision 8). */
export const sessionIdFrom = (uuid: string): string => `ses_${hexOf(uuid)}`;

/** The instructions message's id, chosen by the Runner from a new UUID. */
export const messageIdFrom = (uuid: string): string => `msg_${hexOf(uuid)}`;

/** OpenCode's server password for one run, from two new random UUIDs (64 hexadecimal characters). */
export const serverPasswordFrom = (first: string, second: string): string =>
  `${hexOf(first)}${hexOf(second)}`;
