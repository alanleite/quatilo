import { maskText } from "./mask.ts";
import type { Problem, ProblemKind } from "./rows.ts";

const byState: Readonly<Record<string, ProblemKind>> = {
  "42P01": "missing-table",
  "42703": "changed-column",
  "3F000": "missing-schema",
  "57014": "timeout",
  "55P03": "timeout",
  "25006": "read-only",
};

const lostCodes = new Set([
  "CONNECTION_CLOSED",
  "CONNECTION_DESTROYED",
  "CONNECT_TIMEOUT",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
  "57P01",
  "57P02",
  "57P03",
  "3D000",
  "28P01",
  "28000",
]);

/** Names what a database error means for the page, from its code and message. */
export function problemOf(code: string | null, message: string): Problem {
  const kind: ProblemKind =
    code === null
      ? "error"
      : (byState[code] ??
        (lostCodes.has(code) || /^08/.test(code) ? "unreachable" : "error"));
  return { kind, code, message: maskText(message) };
}
