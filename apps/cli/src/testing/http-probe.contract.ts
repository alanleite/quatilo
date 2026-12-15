import { expect, test } from "bun:test";
import type { HttpProbe } from "../ports.ts";

export function httpProbeContract(
  label: string,
  setup: () => Promise<{ http: HttpProbe; url: string; stop: () => void }>,
) {
  test(`HTTP probe: ${label} reports status without following redirects`, async () => {
    const { http, url, stop } = await setup();
    try {
      expect(await http.status(`${url}/catalog`)).toBe(401);
      expect(await http.status(`${url}/redirect`)).toBe(302);
    } finally {
      stop();
    }
    expect(await http.status(`${url}/catalog`)).toBeNull();
  });
}
