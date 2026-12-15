// A local stand-in for the two GitHub endpoints the Runner calls
// (specs/015-runner-repositories, research R11). Tests require IPv6 loopback
// to keep this listener away from Docker's IPv4 previews. It keeps open pull
// requests per repository and records every method, path and authorization.

type Pull = { number: number; head: string; base: string; title: string };

export type StandIn = Readonly<{
  url: string;
  /** Every request, in order. */
  requests: () => readonly Readonly<{
    method: string;
    path: string;
    authorization: string | null;
  }>[];
  pulls: (
    owner: string,
    name: string,
  ) => readonly Readonly<{ number: number; head: string; base: string }>[];
  /** The next POST opens the pull request but answers 422, as when someone opened it meanwhile. */
  answer422Once: () => void;
  stop: () => Promise<void>;
}>;

export function startGitHubStandIn(
  options: Readonly<{
    failing?: boolean;
    port?: number;
    gitDatabase?: (request: Request) => Promise<Response>;
  }> = {},
): StandIn {
  const pulls = new Map<string, Pull[]>();
  const log: { method: string; path: string; authorization: string | null }[] =
    [];
  let next = 0;
  let answer422 = false;
  const server = Bun.serve({
    hostname: "::1",
    port: options.port ?? 0,
    fetch: async (request) => {
      const url = new URL(request.url);
      log.push({
        method: request.method,
        path: `${url.pathname}${url.search}`,
        authorization: request.headers.get("authorization"),
      });
      if (options.failing) return new Response("down", { status: 500 });
      if (url.pathname.startsWith("/repos/") && url.pathname.includes("/git/"))
        return (
          options.gitDatabase?.(request) ?? new Response(null, { status: 404 })
        );
      const found = /^\/repos\/([^/]+)\/([^/]+)\/pulls$/.exec(url.pathname);
      if (found === null) return new Response("not found", { status: 404 });
      const key = `${decodeURIComponent(found[1] ?? "")}/${decodeURIComponent(found[2] ?? "")}`;
      const owner = decodeURIComponent(found[1] ?? "");
      const list = pulls.get(key) ?? [];
      const html = (n: number) => `https://github.example/${key}/pull/${n}`;
      if (request.method === "GET") {
        const head = url.searchParams.get("head") ?? "";
        const base = url.searchParams.get("base");
        const matching = list.filter(
          (p) =>
            `${owner}:${p.head}` === head && (base === null || p.base === base),
        );
        return Response.json(
          matching.map((p) => ({ number: p.number, html_url: html(p.number) })),
        );
      }
      if (request.method === "POST") {
        const body = (await request.json()) as {
          head: string;
          base: string;
          title: string;
        };
        if (list.some((p) => p.head === body.head && p.base === body.base))
          return Response.json({ message: "exists" }, { status: 422 });
        next += 1;
        pulls.set(key, [
          ...list,
          { number: next, head: body.head, base: body.base, title: body.title },
        ]);
        if (answer422) {
          answer422 = false;
          return Response.json({ message: "exists" }, { status: 422 });
        }
        return Response.json(
          { number: next, html_url: html(next) },
          { status: 201 },
        );
      }
      return new Response("method", { status: 405 });
    },
  });
  return {
    url: server.url.origin,
    requests: () => log.slice(),
    pulls: (owner, name) =>
      (pulls.get(`${owner}/${name}`) ?? []).map(({ number, head, base }) => ({
        number,
        head,
        base,
      })),
    answer422Once: () => {
      answer422 = true;
    },
    stop: async () => {
      await server.stop(true);
    },
  };
}
