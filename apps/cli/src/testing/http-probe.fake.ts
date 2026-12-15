import type { HttpProbe } from "../ports.ts";

export function createFakeHttpProbe() {
  const statuses = new Map<string, number>();
  const http: HttpProbe = {
    status: async (address) => statuses.get(address) ?? null,
  };
  return { http, statuses };
}
