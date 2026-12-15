import type { TokenProvider } from "../ports.ts";

export function fakeTokenProvider() {
  let requests = 0;
  let token: string | null = null;
  let failing = false;
  let pending: Promise<Awaited<ReturnType<TokenProvider["get"]>>> | null = null;
  const provider: TokenProvider = {
    async get() {
      if (token !== null) return { token };
      if (pending !== null) return pending;
      pending = Promise.resolve().then(() => {
        requests++;
        if (failing) {
          failing = false;
          return { failed: "GitHub App authentication failed" };
        }
        token = `token-${requests}`;
        return { token };
      });
      try {
        return await pending;
      } finally {
        pending = null;
      }
    },
    invalidate() {
      token = null;
    },
  };
  return {
    provider,
    expire: () => {
      token = null;
    },
    fail: () => {
      failing = true;
    },
    count: () => requests,
  };
}
