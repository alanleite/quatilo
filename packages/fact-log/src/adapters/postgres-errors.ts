// How postgres.js reports a lost connection (research R10).

const lostConnectionCodes = new Set([
  "CONNECTION_CLOSED",
  "CONNECTION_DESTROYED",
  "CONNECT_TIMEOUT",
]);

const lostConnectionErrnos = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "EPIPE",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
]);

/** SQLSTATEs where the server ended or refused the connection. */
const lostConnectionStates = new Set(["57P01", "57P02", "57P03"]);

/**
 * Whether an error means the connection to PostgreSQL was lost, so nobody
 * knows whether the transaction committed (research R10).
 */
export function isLostConnection(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, errno } = error as { code?: unknown; errno?: unknown };
  if (typeof code === "string") {
    if (lostConnectionCodes.has(code) || lostConnectionErrnos.has(code))
      return true;
    if (lostConnectionStates.has(code) || /^08[0-9A-Z]{3}$/.test(code))
      return true;
  }
  return typeof errno === "string" && lostConnectionErrnos.has(errno);
}
