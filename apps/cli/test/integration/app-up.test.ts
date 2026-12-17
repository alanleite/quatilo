import { expect, test } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import {
  isFactWriteRefused,
  postgresFactStore,
  writeFacts,
} from "@quatilo/fact-log";
import postgres from "postgres";

const repository = resolve(import.meta.dir, "../../../..");

async function freePort(): Promise<number> {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response(),
  });
  const port = server.port as number;
  server.stop(true);
  return port;
}

test("quatilo up starts both components with App settings outside their sessions", async () => {
  const parent = join(repository, ".studio-test");
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(parent, "app-up-"));
  const workspace = join(root, "workspace");
  const data = join(root, "data");
  const credentials = join(root, "credentials");
  const privateDir = mkdtempSync(join(tmpdir(), "quatilo-app-up-"));
  const key = join(privateDir, "key.pem");
  mkdirSync(credentials);
  cpSync(join(repository, "examples/workspace"), workspace, {
    recursive: true,
    filter: (path) =>
      !/^(?:\.env(?:\.|$)|node_modules$|plugins$)/i.test(basename(path)),
  });
  writeFileSync(key, "fake-private-key-sentinel");
  writeFileSync(
    join(workspace, ".env"),
    `QUATILO_GITHUB_APP_ID=123\nQUATILO_GITHUB_INSTALLATION_ID=456\nQUATILO_GITHUB_PRIVATE_KEY_FILE=${key}\n`,
  );
  const port = await freePort();
  const databasePort = await freePort();
  const webPort = await freePort();
  const v0Repository = join(root, "v0");
  cpSync(join(repository, "scripts"), join(v0Repository, "scripts"), {
    recursive: true,
  });
  for (const app of ["cli", "studio", "studio-web", "orchestrator", "runner"]) {
    cpSync(join(repository, "apps", app), join(v0Repository, "apps", app), {
      recursive: true,
      filter: (path) => !["node_modules", "test"].includes(basename(path)),
    });
  }
  for (const pkg of ["fact-log", "work-queue", "content-store"]) {
    cpSync(
      join(repository, "packages", pkg, "sql"),
      join(v0Repository, "packages", pkg, "sql"),
      { recursive: true },
    );
  }
  cpSync(
    join(repository, "apps/dashboard/sql"),
    join(v0Repository, "apps/dashboard/sql"),
    { recursive: true },
  );
  const v0Prepare = join(v0Repository, "scripts/db-prepare.ts");
  const currentPrepare = readFileSync(v0Prepare, "utf8");
  const registry =
    /export const migrations: readonly Migration\[\] = \[([\s\S]*?)\n\];/;
  if (!registry.test(currentPrepare))
    throw new Error("migration fixture no longer matches registry");
  writeFileSync(
    v0Prepare,
    currentPrepare.replace(
      registry,
      "export const migrations: readonly Migration[] = [];",
    ),
  );
  const cliArgs = [
    "bun",
    join(v0Repository, "apps/cli/src/main.ts"),
    "up",
    "--workspace",
    workspace,
    "--credentials",
    credentials,
    "--data",
    data,
    "--port",
    String(port),
    "--database-port",
    String(databasePort),
    "--web-port",
    String(webPort),
  ];
  const child = Bun.spawn(cliArgs, {
    stdout: "inherit",
    stderr: "pipe",
    env: { ...globalThis.process.env, DATABASE_URL: "" },
  });
  let output = "";
  const reading = (async () => {
    for await (const chunk of child.stderr) {
      const text = new TextDecoder().decode(chunk);
      output += text;
      globalThis.process.stderr.write(text);
    }
  })();
  let restarted: ReturnType<typeof Bun.spawn> | undefined;
  try {
    const deadline = Date.now() + 60_000;
    let ready = false;
    while (Date.now() < deadline && child.exitCode === null) {
      ready = await fetch(`http://127.0.0.1:${port}/catalog`).then(
        (r) => r.status === 401,
        () => false,
      );
      if (ready && existsSync(join(data, "runner.json"))) break;
      await Bun.sleep(100);
    }
    expect(ready).toBe(true);
    await Bun.sleep(1500);
    expect(child.exitCode).toBeNull();
    // The first account: for the first member, since the machine's user is
    // not in the example team; its password is shown once and kept nowhere.
    const shown = output.match(
      /Sign in as ([a-z0-9._-]+) with the password ([0-9a-f]{32})/,
    );
    expect(shown?.[1]).toBe("ana");
    const password = shown?.[2] as string;
    const signedIn = await fetch(`http://127.0.0.1:${port}/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "ana", password }),
    });
    expect(signedIn.status).toBe(201);
    for (const file of readdirSync(data, { recursive: true }))
      if (statSync(join(data, String(file))).isFile())
        expect(readFileSync(join(data, String(file)), "utf8")).not.toContain(
          password,
        );
    const text = readFileSync(join(data, "runner.json"), "utf8");
    expect(JSON.parse(text).code.app).toEqual({
      appId: "123",
      installationId: "456",
      privateKeyFile: key,
    });
    expect(text).not.toContain("fake-private-key-sentinel");
    expect(existsSync(join(data, "code-token"))).toBe(false);
    const state = JSON.parse(
      readFileSync(join(data, "state.json"), "utf8"),
    ) as {
      passwords: { superuser: string };
    };
    const sql = postgres(
      `postgresql://quatilo:${state.passwords.superuser}@127.0.0.1:${databasePort}/quatilo`,
      { max: 1 },
    );
    const store = postgresFactStore(sql);
    await store.transaction(async (tx) => {
      await store.lockPosition(tx, "restart-proof");
      await store.movePosition(tx, "restart-proof", 77);
      return { commit: true, result: undefined };
    });
    const before = await store.transaction(async (tx) => ({
      commit: false,
      result: await store.lockPosition(tx, "restart-proof"),
    }));
    const artifact = crypto.randomUUID();
    const flowRun = crypto.randomUUID();
    await sql`insert into quatilo.artifacts (id, created_by, created_at, current_flow_run)
      values (${artifact}, 'ana', '2026-01-01T00:00:00Z', ${flowRun})`;
    await sql`insert into quatilo.flow_runs
      (id, artifact, ordinal, flow, state, current_step, started_by, started_at)
      values (${flowRun}, ${artifact}, 1, '{}'::jsonb, 'running', 0, 'ana', now())`;
    await sql`insert into quatilo.versions (flow_run, step_index, number, recorded_at)
      values (${flowRun}, 0, 1, now())`;
    const work = crypto.randomUUID();
    await sql`insert into quatilo.work_items
      (id, type, version, time, producer, actor_kind, actor_id, artifact, payload, state)
      values (${work}, 'session.run', 1, now(), 'studio', 'component', 'studio',
        ${artifact}, '{}'::jsonb, 'completed')`;
    const fact = crypto.randomUUID();
    await store.transaction(async (tx) => {
      const written = await writeFacts(store, tx, [
        {
          id: fact,
          type: "run.validated",
          version: 1,
          time: new Date().toISOString(),
          producer: "runner",
          actor: { kind: "component", id: "runner/test" },
          flowRun,
          causedBy: work,
          payload: { runId: work, attempt: 1 },
        },
      ]);
      if (isFactWriteRefused(written)) throw new Error("fact refused");
      return { commit: true, result: null };
    });
    const factsBefore = await store.transaction(async (tx) => ({
      commit: false,
      result: await store.ofFlowRun(tx, flowRun),
    }));
    const factsHash = new Bun.CryptoHasher("sha256")
      .update(JSON.stringify(factsBefore))
      .digest("hex");
    const [artifactBefore] = await sql<{ hash: string }[]>`
      select md5(to_jsonb(a)::text) as hash from quatilo.artifacts a where id = ${artifact}`;
    const [dataBefore] = await sql<{ hash: string }[]>`
      select md5(
        (select (to_jsonb(f) - 'reopened_from' - 'reopened_step' - 'reopen_reason')::text from quatilo.flow_runs f where id = ${flowRun}) ||
        (select to_jsonb(v)::text from quatilo.versions v where flow_run = ${flowRun}) ||
        (select row_to_json(w)::text from quatilo.work_items w where id = ${work})
      ) as hash`;
    await sql.end({ timeout: 5 });
    child.kill("SIGINT");
    expect(await child.exited).toBe(0);
    await reading;
    const copiedRepository = join(root, "candidate");
    cpSync(join(repository, "scripts"), join(copiedRepository, "scripts"), {
      recursive: true,
    });
    for (const directory of [
      "packages/fact-log",
      "packages/work-queue",
      "packages/content-store",
      "apps/studio",
      "apps/orchestrator",
      "apps/dashboard",
    ]) {
      cpSync(
        join(repository, directory, "sql"),
        join(copiedRepository, directory, "sql"),
        {
          recursive: true,
        },
      );
    }
    cpSync(
      join(repository, "apps/orchestrator/migrations"),
      join(copiedRepository, "apps/orchestrator/migrations"),
      { recursive: true },
    );
    mkdirSync(join(copiedRepository, "apps/studio/src/adapters"), {
      recursive: true,
    });
    cpSync(
      join(repository, "apps/studio/src/adapters/artifact-list-migration.ts"),
      join(
        copiedRepository,
        "apps/studio/src/adapters/artifact-list-migration.ts",
      ),
    );
    const preparePath = join(copiedRepository, "scripts/db-prepare.ts");
    const original = readFileSync(preparePath, "utf8");
    const marker = "];\n\nexport async function prepareDatabase";
    const fixture = `  { name: "005-synthetic", text: "create table quatilo.synthetic_migration (value integer)" },\n${marker}`;
    if (!original.includes(marker))
      throw new Error("migration fixture no longer matches registry");
    writeFileSync(preparePath, original.replace(marker, fixture));
    const { up } = await import("../../src/app/up.ts");
    const { docker } = await import("../../src/adapters/docker.ts");
    const { files } = await import("../../src/adapters/files.ts");
    const { processes } = await import("../../src/adapters/processes.ts");
    const { randomness } = await import("../../src/adapters/randomness.ts");
    let stop!: () => void;
    const stopped = new Promise<void>((done) => {
      stop = done;
    });
    const localProcesses = {
      ...processes,
      start(command: readonly string[], env: Record<string, string>) {
        return processes.start(
          command.map((arg) => arg.replace(copiedRepository, repository)),
          env,
        );
      },
      run(
        command: readonly string[],
        env: Record<string, string>,
        stdin: Parameters<typeof processes.run>[2],
      ) {
        return processes.run(
          command.map((arg) =>
            arg.endsWith("apps/studio/src/main.ts")
              ? arg.replace(copiedRepository, repository)
              : arg,
          ),
          env,
          stdin,
        );
      },
    };
    const restartLines: string[] = [];
    const running = up(
      {
        docker,
        files,
        processes: localProcesses,
        randomness,
        report: (line: string) => {
          restartLines.push(line);
          console.error(line);
        },
      },
      {
        repository: copiedRepository,
        bundled: false,
        workspace,
        credentials,
        data,
        port,
        databasePort,
        webPort,
        webHost: "127.0.0.1",
        systemUser: "ana",
        userAdd: "quatilo user add --data",
        stopRequested: stopped,
      },
    );
    let restartReady = false;
    const restartDeadline = Date.now() + 60_000;
    while (Date.now() < restartDeadline) {
      restartReady = await fetch(`http://127.0.0.1:${port}/catalog`).then(
        (r) => r.status === 401,
        () => false,
      );
      if (restartReady) break;
      await Bun.sleep(100);
    }
    expect(restartReady).toBe(true);
    // An account exists: the restart creates none and says nothing of it.
    expect(restartLines.join("\n")).not.toContain("Sign in as");
    expect(restartLines.join("\n")).not.toContain("first account");
    const again = postgres(
      `postgresql://quatilo:${state.passwords.superuser}@127.0.0.1:${databasePort}/quatilo`,
      { max: 1 },
    );
    try {
      const againStore = postgresFactStore(again);
      const after = await againStore.transaction(async (tx) => ({
        commit: false,
        result: await againStore.lockPosition(tx, "restart-proof"),
      }));
      expect(after).toBe(before);
      expect(after).toBe(77);
      const accounts = await again<{ username: string }[]>`
        select username from quatilo.accounts`;
      expect(accounts.map((a) => a.username)).toEqual(["ana"]);
      const [artifactAfter] = await again<
        { hash: string; selection_revision: string; tags: string[] }[]
      >`
        select md5((to_jsonb(a) - 'updated_at' - 'selection_revision' - 'tags')::text) as hash,
          selection_revision::text, tags from quatilo.artifacts a where id = ${artifact}`;
      expect(artifactAfter?.hash).toEqual(artifactBefore?.hash);
      expect(artifactAfter?.selection_revision).toBe("0");
      expect(artifactAfter?.tags).toEqual([]);
      const [dataAfter] = await again<{ hash: string }[]>`
        select md5(
          (select (to_jsonb(f) - 'reopened_from' - 'reopened_step' - 'reopen_reason')::text from quatilo.flow_runs f where id = ${flowRun}) ||
          (select (to_jsonb(v) - 'generation_files')::text from quatilo.versions v where flow_run = ${flowRun}) ||
          (select row_to_json(w)::text from quatilo.work_items w where id = ${work})
        ) as hash`;
      expect(dataBefore?.hash).toBeDefined();
      expect(dataAfter).toEqual(dataBefore);
      expect([
        ...(await again`
          select reopened_from, reopened_step, reopen_reason, state
          from quatilo.flow_runs where id = ${flowRun}`),
      ]).toEqual([
        {
          reopened_from: null,
          reopened_step: null,
          reopen_reason: null,
          state: expect.any(String),
        },
      ]);
      const [legacyVersion] = await again<{ generation_files: unknown }[]>`
        select generation_files from quatilo.versions where flow_run = ${flowRun}`;
      expect(legacyVersion?.generation_files).toBeNull();
      const factsAfter = await againStore.transaction(async (tx) => ({
        commit: false,
        result: await againStore.ofFlowRun(tx, flowRun),
      }));
      expect(
        new Bun.CryptoHasher("sha256")
          .update(JSON.stringify(factsAfter))
          .digest("hex"),
      ).toBe(factsHash);
      expect([
        ...(await again`select name from quatilo.schema_history order by position`),
      ]).toEqual([
        { name: "V0" },
        { name: "001-artifact-archive" },
        { name: "002-studio-artifact-list" },
        { name: "003-launch-facts" },
        { name: "content-store-001-studio-write" },
        { name: "002-artifact-library" },
        { name: "003-round-library" },
        { name: "004-studio-comment-anchors" },
        { name: "004-managed-launches" },
        { name: "fact-log-001-launch-decision" },
        { name: "dashboard-001-reader" },
        { name: "005-studio-artifact-tags" },
        { name: "006-studio-reopen-step" },
        { name: "005-orchestrator-followed-pull-requests" },
        { name: "005-synthetic" },
      ]);
      expect([
        ...(await again`select to_regclass('quatilo.synthetic_migration') is not null as applied`),
      ]).toEqual([{ applied: true }]);
      await again`update quatilo.artifacts set archived_at = now(), archived_by = 'ana'
        where id = ${artifact}`;
    } finally {
      await again.end({ timeout: 5 });
      stop();
      expect(await running).toBe(0);
    }
  } finally {
    if (restarted && restarted.exitCode === null) restarted.kill("SIGINT");
    await restarted?.exited;
    if (child.exitCode === null) child.kill("SIGINT");
    await child.exited;
    const stateFile = join(data, "state.json");
    if (existsSync(stateFile)) {
      const state = JSON.parse(readFileSync(stateFile, "utf8")) as {
        id?: unknown;
      };
      if (typeof state.id === "string" && /^[0-9a-f]{12}$/.test(state.id)) {
        const removeVolume = Bun.spawn(
          ["docker", "volume", "rm", `quatilo-up-${state.id}`],
          {
            stdout: "ignore",
            stderr: "ignore",
          },
        );
        await removeVolume.exited;
      }
    }
    rmSync(root, { recursive: true, force: true });
    rmSync(privateDir, { recursive: true, force: true });
  }
}, 90_000);
