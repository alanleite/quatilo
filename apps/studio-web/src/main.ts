// The Studio web app's server (specs/008-studio-web/contracts/web.md): builds
// the page, serves it, and passes /api/* to Studio.
//
//   bun apps/studio-web/src/main.ts serve --studio <url> [--host <address>] [--port <n>]
import { lstat, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { buildPage, linkedPage, standalonePage } from "./adapters/bundle.ts";
import { createProxy } from "./adapters/proxy.ts";
import { isArgumentsRefused, parseCommand } from "./domain/command.ts";
import { readNavigation } from "./domain/navigation.ts";

export async function main(argv: readonly string[]): Promise<number> {
  if (argv[0] === "build-assets") {
    if (argv.length > 3 || !argv[1]) {
      console.error("usage: studio-web build-assets <output> [metafile]");
      return 2;
    }
    const bundle = await buildPage(argv[2]);
    if (Array.isArray(bundle)) {
      for (const line of bundle) console.error(line);
      return 1;
    }
    await Bun.write(argv[1], JSON.stringify(bundle));
    return 0;
  }
  const validating = argv[0] === "validate";
  const command = parseCommand(validating ? ["serve", ...argv.slice(1)] : argv);
  if (isArgumentsRefused(command)) {
    for (const p of command.problems) console.error(p);
    return 2;
  }
  if (validating) {
    if (command.workspace) {
      try {
        if (!(await stat(command.workspace)).isDirectory()) {
          console.error(`--workspace ${command.workspace} is not a folder`);
          return 2;
        }
      } catch {
        console.error(`--workspace ${command.workspace} is not a folder`);
        return 2;
      }
      const path = join(command.workspace, "studio-navigation.json");
      try {
        const navigation = readNavigation(await readFile(path, "utf8"));
        if ("problems" in navigation) {
          for (const problem of navigation.problems)
            console.error(`${path}: ${problem}`);
          return 2;
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          try {
            await lstat(path);
          } catch (linkError) {
            if ((linkError as NodeJS.ErrnoException).code === "ENOENT")
              return 0;
          }
        }
        console.error(`${path} cannot be read`);
        return 2;
      }
    }
    return 0;
  }
  const bundle = await buildPage();
  if (Array.isArray(bundle)) {
    for (const line of bundle) console.error(line);
    console.error("the page did not build");
    return 1;
  }
  const built = bundle as Exclude<typeof bundle, readonly string[]>;
  const navigationFile = command.workspace
    ? Bun.file(`${command.workspace}/studio-navigation.json`)
    : null;
  const navigation =
    navigationFile && (await navigationFile.exists())
      ? await navigationFile.text()
      : null;
  const withNavigation = (html: string) =>
    navigation === null
      ? html
      : html.replace(
          '<div id="root"></div>',
          `<div id="root"></div><script>window.__QUATILO_NAVIGATION__=${JSON.stringify(navigation).replaceAll("<", "\\u003c")}</script>`,
        );
  const pages = {
    linked: withNavigation(linkedPage(built)),
    standalone: withNavigation(standalonePage(built)),
  };
  const proxy = createProxy(command.studio);
  const send = (body: string, type: string) =>
    new Response(body, {
      headers: { "content-type": type, "cache-control": "no-store" },
    });
  const server = Bun.serve({
    hostname: command.host,
    port: command.port,
    async fetch(request, server) {
      const { pathname } = new URL(request.url);
      if (pathname === "/api" || pathname.startsWith("/api/")) {
        server.timeout(request, 0);
        return proxy(request);
      }
      if (request.method !== "GET")
        return new Response("not found", { status: 404 });
      if (pathname === "/")
        return send(pages.linked, "text/html; charset=utf-8");
      if (pathname === "/standalone")
        return send(pages.standalone, "text/html; charset=utf-8");
      if (pathname === "/app.js")
        return send(built.js, "text/javascript; charset=utf-8");
      if (pathname === "/app.css")
        return send(built.css, "text/css; charset=utf-8");
      return new Response("not found", { status: 404 });
    },
  });
  const host = command.host.includes(":") ? `[${command.host}]` : command.host;
  console.error(`Studio web app: http://${host}:${server.port}`);
  await new Promise<void>((done) => {
    for (const signal of ["SIGINT", "SIGTERM"] as const)
      process.on(signal, () => done());
  });
  server.stop(true);
  return 0;
}

if (import.meta.main) {
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (error) {
    console.error(
      `the Studio web app stopped on a defect: ${(error as { message?: string }).message ?? String(error)}`,
    );
    process.exit(1);
  }
}
