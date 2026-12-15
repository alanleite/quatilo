// The `studio` command (specs/007-studio/contracts/cli.md): `serve` runs the
// Studio API on 127.0.0.1 and the fact reader that records rounds; `user-add`
// creates a local account and `user-password` replaces its password. It
// composes the adapters with DATABASE_URL, which names Studio's database user.
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import {
  createReader,
  isReaderStopped,
  postgresFactStore,
  systemClock as readerClock,
} from "@quatilo/fact-log";
import postgres, { type Sql, type TransactionSql } from "postgres";
import { createFolderWorkspace } from "./adapters/folder-workspace.ts";
import { validateWorkspace } from "./app/validate-workspace.ts";
import { createLocalAccounts } from "./adapters/local-accounts.ts";
import { createLogFacts } from "./adapters/log-facts.ts";
import { createPostgresArtifactEvents } from "./adapters/postgres-artifact-events.ts";
import { createPostgresContent } from "./adapters/postgres-content.ts";
import { createPostgresStudioStore } from "./adapters/postgres-studio-store.ts";
import { createQueueWorkRequests } from "./adapters/queue-work-requests.ts";
import { sendEvents } from "./adapters/stream-events.ts";
import { systemClock } from "./adapters/system-clock.ts";
import { createTeamsRoles } from "./adapters/teams-roles.ts";
import { uuidIds } from "./adapters/uuid-ids.ts";
import {
  addAccount,
  addFirstAccount,
  changePassword,
  personOf,
} from "./app/accounts.ts";
import type { StudioPorts } from "./app/context.ts";
import { handleFact } from "./app/handle-fact.ts";
import { handleRequest } from "./app/handle-request.ts";
import { readRevision } from "./app/operations.ts";
import { projectFact } from "./app/project-fact.ts";
import { bearerToken } from "./domain/api.ts";
import { isArgumentsRefused, parseCommand, usage } from "./domain/command.ts";
import { isRefusal } from "./domain/errors.ts";
import { typePassword } from "./domain/password.ts";

const reasonOf = (error: unknown): string => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : String(error);
};

const isFolder = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

function databaseUrlProblems(url: string): string[] {
  if (url === "")
    return ["DATABASE_URL is not set; it names Studio's database user"];
  try {
    const parsed = new URL(url);
    return parsed.protocol === "postgres:" || parsed.protocol === "postgresql:"
      ? []
      : ["DATABASE_URL is not a postgres:// or postgresql:// URL"];
  } catch {
    return ["DATABASE_URL is not a URL"];
  }
}

function composePorts(
  sql: Sql,
  workspace: string,
): StudioPorts<TransactionSql> {
  const folder = createFolderWorkspace(workspace);
  return {
    store: createPostgresStudioStore(sql),
    work: createQueueWorkRequests(sql),
    facts: createLogFacts(sql),
    artifactEvents: createPostgresArtifactEvents(sql),
    content: createPostgresContent(sql),
    workspace: folder,
    auth: createLocalAccounts(sql),
    roles: createTeamsRoles(folder),
    clock: systemClock,
    ids: uuidIds,
  };
}

const json = (status: number, body: unknown) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: body === null ? {} : { "content-type": "application/json" },
  });

/** A stream that says only that the artifact changed (research R6). */
function updates(
  ports: StudioPorts<TransactionSql>,
  artifact: string,
  token: string | null,
  signal: AbortSignal,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        let last = await readRevision(ports, artifact);
        let quiet = 0;
        if (isRefusal(await personOf(ports, token))) return;
        controller.enqueue(encoder.encode(": connected\n\n"));
        while (!signal.aborted) {
          await Bun.sleep(1000);
          if (signal.aborted || isRefusal(await personOf(ports, token))) break;
          const now = await readRevision(ports, artifact);
          if (now !== last) {
            last = now;
            quiet = 0;
            if (isRefusal(await personOf(ports, token))) break;
            controller.enqueue(encoder.encode("event: changed\ndata: \n\n"));
          } else if (++quiet >= 15) {
            quiet = 0;
            if (isRefusal(await personOf(ports, token))) break;
            controller.enqueue(encoder.encode(": still here\n\n"));
          }
        }
      } catch {
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
    },
  });
}

function artifactEvents(
  ports: StudioPorts<TransactionSql>,
  artifact: string,
  after: string,
  token: string | null,
  signal: AbortSignal,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        let position = after;
        if (isRefusal(await personOf(ports, token))) return;
        controller.enqueue(encoder.encode(": connected\n\n"));
        while (!signal.aborted) {
          const events = await ports.artifactEvents.after(artifact, position);
          if (isRefusal(await personOf(ports, token))) break;
          if (
            !(await sendEvents(
              events,
              async () => !isRefusal(await personOf(ports, token)),
              (event) => {
                position = String(event.position);
                controller.enqueue(
                  encoder.encode(
                    `id: ${position}\ndata: ${JSON.stringify(event)}\n\n`,
                  ),
                );
              },
            ))
          )
            return;
          await Bun.sleep(1000);
        }
      } catch {
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
    },
  });
}

function collectionUpdates(
  ports: StudioPorts<TransactionSql>,
  token: string | null,
  signal: AbortSignal,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        let last = await ports.store.collectionRevision();
        let quiet = 0;
        if (isRefusal(await personOf(ports, token))) return;
        controller.enqueue(encoder.encode("event: ready\ndata: \n\n"));
        while (!signal.aborted) {
          await Bun.sleep(1000);
          if (signal.aborted || isRefusal(await personOf(ports, token))) break;
          const now = await ports.store.collectionRevision();
          if ((controller.desiredSize ?? 0) <= 0) continue;
          if (now !== last) {
            if (isRefusal(await personOf(ports, token))) break;
            controller.enqueue(encoder.encode("event: changed\ndata: \n\n"));
            last = now;
            quiet = 0;
          } else if (++quiet >= 15) {
            if (isRefusal(await personOf(ports, token))) break;
            controller.enqueue(encoder.encode(": still here\n\n"));
            quiet = 0;
          }
        }
      } catch {
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
    },
  });
}

/**
 * The parsed JSON body. A body that is not JSON becomes a value no route
 * accepts, so the token is still checked first and the route answers
 * `invalid-request` after it.
 */
async function readBody(request: Request): Promise<unknown> {
  if (request.method !== "POST" && request.method !== "PUT") return undefined;
  if (
    request.method === "POST" &&
    /^\/artifacts\/[^/]+\/files$/.test(new URL(request.url).pathname)
  ) {
    const type = request.headers.get("content-type") ?? "";
    if (!type.toLowerCase().startsWith("multipart/form-data;") || !request.body)
      return { invalidMultipart: true };
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        length += chunk.value.byteLength;
        if (length > 10_100_000) {
          await reader.cancel();
          return { tooLarge: true };
        }
        chunks.push(new Uint8Array(chunk.value));
      }
      const form = await new Response(
        new Blob(chunks as Uint8Array<ArrayBuffer>[]),
        {
          headers: { "content-type": type },
        },
      ).formData();
      const names = form.getAll("name");
      const operations = form.getAll("operationId");
      const files = form.getAll("file");
      if (
        [...form.keys()].length !== 3 ||
        names.length !== 1 ||
        operations.length !== 1 ||
        files.length !== 1 ||
        typeof names[0] !== "string" ||
        typeof operations[0] !== "string" ||
        files[0] === undefined ||
        typeof files[0] === "string"
      )
        return { invalidMultipart: true };
      return {
        name: names[0],
        operationId: operations[0],
        declaredType: files[0].type,
        bytes: new Uint8Array(await files[0].arrayBuffer()),
      };
    } catch {
      return { invalidMultipart: true };
    }
  }
  const text = await request.text();
  if (text === "") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return { notJson: true };
  }
}

async function serve(
  workspace: string,
  port: number,
  sql: Sql,
): Promise<number> {
  const ports = composePorts(sql, workspace);
  const reader = createReader(postgresFactStore(sql), readerClock, {
    name: "studio",
    handle: (fact, tx) =>
      handleFact(
        ports,
        fact as unknown as Readonly<Record<string, unknown>>,
        tx,
      ),
  });
  const eventsReader = createReader(postgresFactStore(sql), readerClock, {
    name: "studio-artifact-events",
    handle: (fact, tx) =>
      projectFact(
        ports.artifactEvents,
        fact as unknown as Readonly<Record<string, unknown>>,
        tx,
        ports.store,
      ),
  });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    idleTimeout: 0,
    async fetch(request) {
      const url = new URL(request.url);
      try {
        if (
          request.method === "POST" &&
          /^\/artifacts\/[^/]+\/files$/.test(url.pathname)
        ) {
          const permission = await handleRequest(ports, {
            method: "GET",
            path: url.pathname,
            authorization: request.headers.get("authorization"),
            body: undefined,
          });
          if ("body" in permission && permission.status !== 200)
            return json(permission.status, permission.body);
        }
        const body = await readBody(request);
        const handled = await handleRequest(ports, {
          method: request.method,
          path: url.pathname,
          authorization: request.headers.get("authorization"),
          body,
          query: Object.fromEntries(
            [...new Set(url.searchParams.keys())].map((key) => [
              key,
              url.searchParams.getAll(key),
            ]),
          ),
          after:
            url.searchParams.getAll("after").length === 1
              ? url.searchParams.get("after")
              : null,
          archived:
            url.searchParams.getAll("archived").length > 1
              ? ""
              : url.searchParams.get("archived"),
        });
        if ("collectionStream" in handled)
          return collectionUpdates(
            ports,
            bearerToken(request.headers.get("authorization")),
            request.signal,
          );
        if ("eventStream" in handled)
          return artifactEvents(
            ports,
            handled.artifact,
            handled.after,
            bearerToken(request.headers.get("authorization")),
            request.signal,
          );
        if ("stream" in handled)
          return updates(
            ports,
            handled.artifact,
            bearerToken(request.headers.get("authorization")),
            request.signal,
          );
        if ("file" in handled)
          return new Response(new Uint8Array(handled.file), {
            headers: {
              "content-type": handled.contentType,
              ...(handled.downloadName === undefined
                ? {}
                : {
                    "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(handled.downloadName).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
                    "x-content-type-options": "nosniff",
                  }),
            },
          });
        return json(handled.status, handled.body);
      } catch (error) {
        console.error(`a request failed on a defect: ${reasonOf(error)}`);
        return json(500, {
          error: { code: "defect", message: "Studio failed" },
        });
      }
    },
  });
  console.error(`Studio listens on http://127.0.0.1:${server.port}`);
  const stopped = new Promise<number>((done) => {
    for (const signal of ["SIGINT", "SIGTERM"] as const)
      process.on(signal, () => done(0));
  });
  const reading = reader.run().then((end) => {
    if (isReaderStopped(end)) {
      const cause = "cause" in end ? `: ${reasonOf(end.cause)}` : "";
      console.error(
        `the fact reader stopped at fact ${end.fact.order} (${end.reason})${cause}`,
      );
      return 1;
    }
    return 0;
  });
  const projecting = eventsReader.run().then((end) => {
    if (isReaderStopped(end)) {
      const cause = "cause" in end ? `: ${reasonOf(end.cause)}` : "";
      console.error(
        `the artifact event reader stopped at fact ${end.fact.order} (${end.reason})${cause}`,
      );
      return 1;
    }
    return 0;
  });
  const code = await Promise.race([stopped, reading, projecting]);
  server.stop(true);
  await reader.stop();
  await eventsReader.stop();
  return code;
}

/**
 * The password: typed at a prompt that hides it when standard input is a
 * terminal, otherwise the first line of standard input; null when the prompt
 * is left with Ctrl-C or Ctrl-D.
 */
async function readPassword(): Promise<string | null> {
  if (!process.stdin.isTTY)
    return ((await Bun.stdin.text()).split("\n")[0] ?? "").replace(/\r$/, "");
  process.stderr.write("Password: ");
  process.stdin.setRawMode(true);
  process.stdin.setEncoding("utf8");
  let typed = "";
  try {
    for await (const chunk of process.stdin) {
      const typing = typePassword(typed, String(chunk));
      if ("password" in typing) return typing.password;
      typed = typing.typed;
    }
    return null;
  } finally {
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stderr.write("\n");
  }
}

/** Exit code: 0 done, 2 refused, 3 `--first` found an account and changed nothing. */
async function accountCommand(
  command: "user-add" | "user-password",
  workspace: string,
  username: string,
  sql: Sql,
  first: boolean,
): Promise<number> {
  const password = await readPassword();
  if (password === null) {
    console.error("no password was given; nothing changed");
    return 2;
  }
  const ports = composePorts(sql, workspace);
  const done =
    command === "user-password"
      ? await changePassword(ports, username, password)
      : first
        ? await addFirstAccount(ports, username, password)
        : await addAccount(ports, username, password);
  if (done === "accounts-exist") return 3;
  if (isRefusal(done)) {
    console.error(done.message);
    for (const p of done.problems ?? []) console.error(p);
    return 2;
  }
  console.error(
    command === "user-add"
      ? `created the account ${username}`
      : `changed the password of ${username}; its sessions ended`,
  );
  return 0;
}

export async function main(argv: readonly string[]): Promise<number> {
  const validating = argv[0] === "validate";
  const command = parseCommand(validating ? ["serve", ...argv.slice(1)] : argv);
  if (isArgumentsRefused(command)) {
    for (const p of [...command.problems, usage]) console.error(p);
    return 2;
  }
  const workspace = resolve(command.workspace);
  if (validating) {
    if (!isFolder(workspace)) {
      console.error(`--workspace ${workspace} is not a folder`);
      return 2;
    }
    const problems = await validateWorkspace(createFolderWorkspace(workspace));
    for (const problem of problems) console.error(problem);
    return problems.length > 0 ? 2 : 0;
  }
  const url = process.env.DATABASE_URL ?? "";
  const problems = [
    ...(isFolder(workspace)
      ? []
      : [`--workspace ${workspace} is not a folder`]),
    ...(command.command === "serve" &&
    !existsSync(resolve(workspace, "catalog.yaml"))
      ? [`--workspace ${workspace} has no catalog.yaml`]
      : []),
    ...databaseUrlProblems(url),
  ];
  if (problems.length > 0) {
    for (const p of problems) console.error(p);
    return 2;
  }
  const sql = postgres(url, {
    max: 10,
    connect_timeout: 5,
    onnotice: () => {},
  });
  try {
    return command.command === "serve"
      ? await serve(workspace, command.port, sql)
      : await accountCommand(
          command.command,
          workspace,
          command.username,
          sql,
          command.first === true,
        );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (import.meta.main) {
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (error) {
    console.error(`Studio stopped on a defect: ${reasonOf(error)}`);
    process.exit(1);
  }
}
