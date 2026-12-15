// Predictable "random" strings.
import type { Randomness } from "../ports.ts";

export function createFakeRandomness(): Randomness {
  let n = 0;
  const next = (length: number) => {
    n += 1;
    return n.toString(16).padStart(length, "0");
  };
  return { id: () => next(12), secret: () => next(32) };
}
