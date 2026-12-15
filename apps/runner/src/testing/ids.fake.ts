// Predictable UUIDs: the first is ...0001, then ...0002, and so on.
import type { Ids } from "../ports.ts";

export function createFakeIds(): Ids {
  let counter = 0;
  return {
    next: () => {
      counter += 1;
      return `00000000-0000-4000-8000-${counter.toString(16).padStart(12, "0")}`;
    },
  };
}
