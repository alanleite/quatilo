// The in-memory Authentication: local accounts with their passwords kept in
// clear, which only a fake may do.
import type { Authentication } from "../ports.ts";

export function createFakeAuthentication(): Authentication {
  const accounts = new Map<string, string>();
  return {
    async verify(username, password) {
      return accounts.get(username) === password;
    },
    async addAccount(username, password) {
      if (accounts.has(username)) return "exists";
      accounts.set(username, password);
      return "created";
    },
    async addFirstAccount(username, password) {
      if (accounts.size > 0) return "accounts-exist";
      accounts.set(username, password);
      return "created";
    },
    async setPassword(username, password) {
      if (!accounts.has(username)) return "unknown";
      accounts.set(username, password);
      return "changed";
    },
  };
}
