// Ids in order, so a test can predict them.
import type { Ids } from "../ports.ts";

export function createFakeIds(): Ids {
  let n = 0;
  let t = 0;
  return {
    next() {
      n += 1;
      return `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
    },
    token() {
      t += 1;
      return t.toString(16).padStart(64, "0");
    },
  };
}
