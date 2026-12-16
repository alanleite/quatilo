// A local stand-in for the GitHub endpoints the Runner calls
// (specs/015-runner-repositories, research R11): listing, opening and, since
// specs/110-reopen-step, updating pull requests. Tests require IPv6 loopback
// to keep this listener away from Docker's IPv4 previews. It keeps open pull
// requests per repository and records every method, path and authorization.

type Pull = {
  number: number;
  head: string;
  base: string;
  title: string;
  body: string;
};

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
  /** The title and body of a pull request, or null. */
  text: (
    owner: string,
    name: string,
    number: number,
  ) => Readonly<{ title: string; body: string }> | null;
  /** The next POST opens the pull request but answers 422, as when someone opened it meanwhile. */
  answer422Once: () => void;
  /** From now on, every PATCH of a pull request answers 403 and changes nothing. */
  refuseUpdates: () => void;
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
  let refusing = false;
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
      const one = /^\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)$/.exec(
        url.pathname,
      );
      if (one !== null) {
        if (request.method !== "PATCH")
          return new Response("method", { status: 405 });
        if (refusing)
          return Response.json({ message: "forbidden" }, { status: 403 });
        const key = `${decodeURIComponent(one[1] ?? "")}/${decodeURIComponent(one[2] ?? "")}`;
        const number = Number(one[3]);
        const list = pulls.get(key) ?? [];
        const pull = list.find((p) => p.number === number);
        if (pull === undefined)
          return Response.json({ message: "Not Found" }, { status: 404 });
        const body = (await request.json()) as {
          title?: string;
          body?: string;
        };
        const changed = {
          ...pull,
          ...(body.title === undefined ? {} : { title: body.title }),
          ...(body.body === undefined ? {} : { body: body.body }),
        };
        pulls.set(
          key,
          list.map((p) => (p === pull ? changed : p)),
        );
        return Response.json({
          number,
          html_url: `https://github.example/${key}/pull/${number}`,
        });
      }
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
          body?: string;
        };
        if (list.some((p) => p.head === body.head && p.base === body.base))
          return Response.json({ message: "exists" }, { status: 422 });
        next += 1;
        pulls.set(key, [
          ...list,
          {
            number: next,
            head: body.head,
            base: body.base,
            title: body.title,
            body: body.body ?? "",
          },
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
    text: (owner, name, number) => {
      const pull = (pulls.get(`${owner}/${name}`) ?? []).find(
        (p) => p.number === number,
      );
      return pull === undefined ? null : { title: pull.title, body: pull.body };
    },
    answer422Once: () => {
      answer422 = true;
    },
    refuseUpdates: () => {
      refusing = true;
    },
    stop: async () => {
      await server.stop(true);
    },
  };
}
