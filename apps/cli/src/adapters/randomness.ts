// Random hexadecimal strings.
import type { Randomness } from "../ports.ts";

const hex = (bytes: number) =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("hex");

export const randomness: Randomness = {
  id: () => hex(6),
  secret: () => hex(16),
};
