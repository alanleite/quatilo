import { httpProbeContract } from "../src/testing/http-probe.contract.ts";
import { createFakeHttpProbe } from "../src/testing/http-probe.fake.ts";

httpProbeContract("fake", async () => {
  const { http, statuses } = createFakeHttpProbe();
  const url = "http://127.0.0.1:4310";
  statuses.set(`${url}/catalog`, 401);
  statuses.set(`${url}/redirect`, 302);
  return { http, url, stop: () => statuses.clear() };
});
