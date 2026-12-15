import type { TokenAnswer } from "./domain/token.ts";

export type TokenProvider = Readonly<{
  get: () => Promise<TokenAnswer>;
  invalidate: () => void;
}>;
