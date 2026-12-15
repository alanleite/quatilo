import { createHash } from "node:crypto";
import type { AlertDigest } from "../ports.ts";

export function alertMessageDigest(message: string): string {
  return createHash("sha256")
    .update(JSON.stringify(message), "utf8")
    .digest("hex");
}

export const alertDigest: AlertDigest = { digest: alertMessageDigest };
