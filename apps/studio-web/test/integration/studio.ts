// Studio as a process, as `quatilo up` starts it, on a disposable test database,
// prepared first as Studio's own integration tests do, with the workspace of
// src/testing/workspace.ts and its two accounts. The web app imports nothing
// of Studio: it starts its command by path, like the CLI.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import postgres from "postgres";
import { databaseUrl } from "../../../../scripts/database.ts";
import {
  databaseUsers,
  passwordsFrom,
} from "../../../../scripts/db-prepare.ts";
import { recreateDatabase } from "../../../../scripts/integration/test-reset.ts";
import {
  briefFlow,
  catalogFile,
  followFlow,
  formFlow,
  modelsFile,
  noteFlow,
  opencodeFile,
  optionsFile,
  pairFlow,
  pairInputFlow,
  password,
  teamFile,
} from "../../src/testing/workspace.ts";

const studioMain = resolve(import.meta.dir, "../../../studio/src/main.ts");

function studioUrl(): string {
  const url = new URL(databaseUrl());
  url.username = databaseUsers.studio;
  url.password = passwordsFrom().studio;
  return url.toString();
}

async function freePort(): Promise<number> {
  const probe = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response(),
  });
  const port = probe.port as number;
  probe.stop(true);
  return port;
}

function writeWorkspace(): string {
  const folder = mkdtempSync(join(tmpdir(), "studio-web-ws-"));
  const write = (path: string, content: unknown) => {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), JSON.stringify(content, null, 2));
  };
  write("catalog.yaml", catalogFile);
  write("studio.yaml", optionsFile);
  write("models.yaml", modelsFile);
  write("opencode.json", opencodeFile);
  write("flows/brief.yaml", briefFlow);
  write("flows/form.yaml", formFlow);
  write("flows/pair.yaml", pairFlow);
  write("flows/pair-input.yaml", pairInputFlow);
  write("flows/follow.yaml", followFlow);
  write("flows/note.yaml", noteFlow);
  write("teams/team.yaml", teamFile);
  write("executions/implement.yaml", {
    id: "implement",
    restart: { roles: ["engineering"] },
  });
  return folder;
}

/** Recreates the schema, starts Studio and adds `ana` and `bea`; `stop` ends Studio and removes the workspace. */
export async function startStudio(): Promise<
  Readonly<{ base: string; stop: () => Promise<void> }>
> {
  const admin = postgres(databaseUrl(), { max: 1, onnotice: () => {} });
  try {
    await recreateDatabase(admin);
  } finally {
    await admin.end({ timeout: 5 });
  }
  const workspace = writeWorkspace();
  const env = { ...process.env, DATABASE_URL: studioUrl() };
  for (const { username } of teamFile.members) {
    const add = Bun.spawn(
      ["bun", studioMain, "user-add", username, "--workspace", workspace],
      {
        env,
        stdin: new TextEncoder().encode(`${password}\n`),
        stdout: "ignore",
        stderr: "pipe",
      },
    );
    if ((await add.exited) !== 0)
      throw new Error(
        `user-add ${username}: ${await new Response(add.stderr).text()}`,
      );
  }
  const port = await freePort();
  const child = Bun.spawn(
    [
      "bun",
      studioMain,
      "serve",
      "--workspace",
      workspace,
      "--port",
      String(port),
    ],
    { env, stdout: "ignore", stderr: "ignore" },
  );
  const stop = async () => {
    child.kill("SIGTERM");
    await child.exited;
    rmSync(workspace, { recursive: true, force: true });
  };
  const base = `http://127.0.0.1:${port}`;
  const until = Date.now() + 15_000;
  for (;;) {
    const status = await fetch(`${base}/catalog`).then(
      (r) => r.status,
      () => 0,
    );
    if (status === 401) return { base, stop };
    if (Date.now() > until) {
      await stop();
      throw new Error("Studio did not start");
    }
    await Bun.sleep(100);
  }
}
