// Usage: bun run dashboard
// Serves the read-only dashboard of the development database: the page, a
// Server-Sent Events stream that sends the board whenever the database
// changes, a frozen snapshot of the page, the content reader and downloads.
// DATABASE_URL names the database; DASHBOARD_HOST (default 127.0.0.1) and
// DASHBOARD_PORT (default 4360) where it listens; DASHBOARD_DATA, when set,
// the installation's data folder the Installation view reads.
import {
  postgresDevDatabase,
  readOnlyConnection,
} from "./adapters/postgres-dev-database.ts";
import { installationFolder } from "./adapters/installation-folder.ts";
import { buildDashboardPage, dashboardPage } from "./adapters/page-bundle.ts";
import { downloadContent, downloadZip, zipEntriesOf } from "./app/download.ts";
import { followBoard } from "./app/follow-board.ts";
import { readArtifact, readArtifacts } from "./app/read-artifacts.ts";
import { readExecutions, readLaunches } from "./app/read-launches.ts";
import { readBoard, readContent } from "./app/read-board.ts";
import { readInstallation } from "./app/read-installation.ts";
import { readTable, readTables } from "./app/read-tables.ts";
import { factFilterOf } from "./domain/board.ts";
import type { Download } from "./domain/download.ts";
import type { Read } from "./domain/rows.ts";
import { databaseTarget, titledPage } from "./domain/target.ts";

export async function main(
  argv: readonly string[],
  url = process.env.DATABASE_URL,
): Promise<number | undefined> {
  if (argv[0] === "build-assets") {
    if (argv.length > 3 || !argv[1]) {
      console.error("usage: dashboard build-assets <output> [metafile]");
      return 2;
    }
    await Bun.write(argv[1], await buildDashboardPage(argv[2]));
    return 0;
  }

  const managed = argv[0] === "serve";
  const port = Number(
    managed ? (argv[2] ?? 4360) : (process.env.DASHBOARD_PORT ?? 4360),
  );
  if (
    managed &&
    ((argv.length !== 1 && (argv.length !== 3 || argv[1] !== "--port")) ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535)
  ) {
    console.error("usage: quatilo serve dashboard [--port <n>]");
    return 2;
  }
  if (!url) {
    console.error(
      "DATABASE_URL is not set; copy .env.example to .env or export it",
    );
    return 2;
  }
  await serve(
    url,
    managed ? "127.0.0.1" : (process.env.DASHBOARD_HOST ?? "127.0.0.1"),
    port,
    managed,
  );
}

async function serve(
  url: string,
  host: string,
  port: number,
  managed: boolean,
) {
  const db = postgresDevDatabase(readOnlyConnection(url));
  const board = readBoard({ db });
  const follow = followBoard({ db, now: () => Date.now(), sleep: Bun.sleep });
  const content = readContent({ db });
  const download = downloadContent({ db });
  const zip = downloadZip({ db });
  const tables = readTables({ db });
  const table = readTable({ db });
  const artifacts = readArtifacts(db);
  const artifact = readArtifact(db);
  const executions = readExecutions(db);
  const launches = readLaunches(db);
  const data = process.env.DASHBOARD_DATA;
  const installation = readInstallation(data ? installationFolder(data) : null);

  const template = titledPage(await dashboardPage(), databaseTarget(url));
  const page = template.replace("<!--snapshot-->", "");

  const filterOf = (params: URLSearchParams) =>
    factFilterOf(
      params.get("type"),
      params.get("producer"),
      params.get("limit"),
    );

  /**
   * The frames of followBoard as a response. A direct stream's write waits
   * while the socket is full, so the next frame is read only once the last one
   * left: a slow page gets the newest board, not a queue. Stops when the
   * browser goes away.
   */
  function stream(params: URLSearchParams, signal: AbortSignal): Response {
    const filter = filterOf(params);
    const source: Bun.DirectUnderlyingSource<Uint8Array> = {
      type: "direct",
      async pull(controller) {
        try {
          for await (const frame of follow(filter, {
            open: () => !signal.aborted,
          })) {
            await controller.write(frame);
          }
        } catch {}
        try {
          controller.close();
        } catch {}
      },
    };
    return new Response(
      new ReadableStream(
        source as unknown as UnderlyingDefaultSource<Uint8Array>,
      ),
      {
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-store",
          connection: "keep-alive",
        },
      },
    );
  }

  const json = (value: unknown) =>
    Response.json(value, { headers: { "cache-control": "no-store" } });

  const html = (text: string, headers: Record<string, string> = {}) =>
    new Response(text, {
      headers: { "content-type": "text/html; charset=utf-8", ...headers },
    });

  /** A file to save, or the problem as JSON with a client error status. */
  function sent(read: Read<Download>): Response {
    if (!read.ok)
      return Response.json(read, {
        status: read.problem.kind === "error" ? 400 : 503,
      });
    return new Response(new Blob([...read.data.parts] as BlobPart[]), {
      headers: {
        "content-type": read.data.contentType,
        "content-disposition": `attachment; filename="${read.data.filename}"`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  }

  /** The page with one board inside, read now, that follows nothing: a frozen view to keep or share. */
  async function snapshot(params: URLSearchParams): Promise<Response> {
    const frozen = JSON.stringify({ board: await board(filterOf(params)) })
      .replaceAll("<", "\\u003c")
      .replaceAll(" ", "\\u2028")
      .replaceAll(" ", "\\u2029");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    return html(
      template.replace(
        "<!--snapshot-->",
        `<script>window.__QUATILO_SNAPSHOT__=${frozen}</script>`,
      ),
      params.has("save")
        ? {
            "content-disposition": `attachment; filename="quatilo-dashboard-${stamp}.html"`,
          }
        : {},
    );
  }

  const server = Bun.serve({
    hostname: host,
    port,
    async fetch(request, server) {
      if (
        managed &&
        !["127.0.0.1", "localhost"].some((address) => {
          const authority = request.headers.get("host");
          return (
            authority === `${address}:${server.port}` ||
            (server.port === 80 && authority === address)
          );
        })
      )
        return new Response("misdirected request", { status: 421 });
      if (request.method !== "GET")
        return new Response("read only", { status: 405 });
      const { pathname, searchParams } = new URL(request.url);
      if (pathname === "/") return html(page);
      if (pathname === "/snapshot") return snapshot(searchParams);
      if (pathname === "/api/stream") {
        server.timeout(request, 0);
        return stream(searchParams, request.signal);
      }
      if (pathname === "/api/board")
        return json(await board(filterOf(searchParams)));
      if (pathname === "/api/tables") return json(await tables());
      if (pathname === "/api/artifacts") return json(await artifacts());
      if (pathname === "/api/executions") return json(await executions());
      if (pathname === "/api/launches") return json(await launches());
      if (pathname === "/api/installation") return json(await installation());
      if (pathname === "/api/artifact")
        return json(await artifact(searchParams.get("id")));
      if (pathname === "/api/table")
        return json(
          await table(
            searchParams.get("name"),
            searchParams.get("offset"),
            searchParams.get("q"),
          ),
        );
      if (pathname === "/api/content")
        return json(
          await content(
            searchParams.get("hash") ?? "",
            searchParams.get("path"),
          ),
        );
      if (pathname === "/api/download")
        return sent(
          await download(
            searchParams.get("hash") ?? "",
            searchParams.get("name"),
          ),
        );
      if (pathname === "/api/zip")
        return sent(
          await zip(
            zipEntriesOf(searchParams.getAll("f")),
            searchParams.get("name"),
          ),
        );
      return new Response("not found", { status: 404 });
    },
  });

  console.log(`Quatilo dashboard of ${databaseTarget(url)} on ${server.url}`);
}

if (import.meta.main) {
  const code = await main(process.argv.slice(2));
  if (code !== undefined) process.exit(code);
}
