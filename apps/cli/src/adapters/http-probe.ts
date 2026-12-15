import type { HttpProbe } from "../ports.ts";

export const httpProbe: HttpProbe = {
  async status(address) {
    try {
      const response = await fetch(address, {
        redirect: "manual",
        signal: AbortSignal.timeout(5_000),
      });
      await response.body?.cancel();
      return response.status;
    } catch {
      return null;
    }
  },
};
