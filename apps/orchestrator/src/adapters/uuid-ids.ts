// Random UUIDs.
import type { Ids } from "../ports.ts";

export const uuidIds: Ids = { next: () => crypto.randomUUID() };
