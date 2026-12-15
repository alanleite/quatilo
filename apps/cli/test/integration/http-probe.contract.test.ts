import { httpProbe } from "../../src/adapters/http-probe.ts";
import { httpProbeContract } from "../../src/testing/http-probe.contract.ts";

httpProbeContract("HTTP", async () => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) =>
      new URL(request.url).pathname === "/catalog"
        ? new Response(null, { status: 401 })
        : new Response(null, {
            status: 302,
            headers: { Location: "/catalog" },
          }),
  });
  return {
    http: httpProbe,
    url: `http://127.0.0.1:${server.port}`,
    stop: () => {
      server.stop(true);
    },
  };
});
