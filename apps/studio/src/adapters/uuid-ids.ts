// Random UUIDs and session tokens.
import type { Ids } from "../ports.ts";

export const uuidIds: Ids = {
  next: () => crypto.randomUUID(),
  token: () =>
    Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex"),
};
