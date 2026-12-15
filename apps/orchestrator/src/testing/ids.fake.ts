// Ids in order, so a test can name them.
import type { Ids } from "../ports.ts";

/** UUIDs in order, so a test can name them. */
export function createFakeIds(): Ids {
  let next = 0;
  return {
    next: () => {
      next += 1;
      return `00000000-0000-4000-8000-${next.toString(16).padStart(12, "0")}`;
    },
  };
}
