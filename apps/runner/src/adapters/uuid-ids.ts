// Random UUIDs (version 4) from the runtime's cryptographic generator.
import type { Ids } from "../ports.ts";

export const uuidIds: Ids = { next: () => crypto.randomUUID() };
