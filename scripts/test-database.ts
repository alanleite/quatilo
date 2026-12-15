// Usage: bun scripts/test-database.ts [--databases <n>] bun test <args...>
// Runs the test command with DATABASE_URL naming a PostgreSQL of its own: a
// Docker container with a random name, host port and password, the image of
// docker-compose.yml and its data in memory. With `--databases <n>` it starts
// n containers at once and runs `bun test` with n workers, each on its own
// database (scripts/test-worker-database.ts). The containers are removed when
// the command ends, fails or is interrupted. A run that was killed before it could
// remove its containers leaves them labelled with its process id; the next
// run on the machine removes them. --db-suite falls back to local PostgreSQL
// 17 clusters without Docker. Supplied database URLs are never used.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { load } from "js-yaml";
import postgres from "postgres";
import { prepareDatabase } from "./db-prepare.ts";
import { enterIntegrationQueue } from "./integration-queue.ts";
import { nativePostgres } from "./test-native-postgres.ts";
import { databaseIntegrationFiles } from "./test-suites.ts";

export const ownerLabel = "quatilo.test-database";

/** The PostgreSQL image of docker-compose.yml, the one every database of the repository uses. */
export function postgresImage(
  root: string = join(import.meta.dir, ".."),
): string {
  const compose = load(
    readFileSync(join(root, "docker-compose.yml"), "utf8"),
  ) as { services?: { postgres?: { image?: unknown } } };
  const image = compose.services?.postgres?.image;
  if (typeof image !== "string" || image === "")
    throw new Error("docker-compose.yml names no image for postgres");
  return image;
}

/** The machine's name without its domain, which macOS adds or drops with the network. */
const shortHost = (host: string) => host.split(".")[0] ?? host;

/** `host/pid` of the run that owns a container. */
export const ownerOf = (host: string, pid: number) =>
  `${shortHost(host)}/${pid}`;

/**
 * The containers left by runs of this machine that no longer run: each line
 * is `<name> <owner label>`; a container of another machine is never touched.
 */
export function staleContainers(
  lines: readonly string[],
  host: string,
  alive: (pid: number) => boolean,
): string[] {
  return lines.flatMap((line) => {
    const [name, owner] = line.trim().split(" ");
    if (!name || !owner) return [];
    const slash = owner.lastIndexOf("/");
    const pid = Number(owner.slice(slash + 1));
    if (
      shortHost(owner.slice(0, slash)) !== shortHost(host) ||
      !Number.isInteger(pid)
    )
      return [];
    return alive(pid) ? [] : [name];
  });
}

export const databaseUrlFor = (
  password: string,
  port: string,
  database = "quatilo",
) => `postgresql://quatilo:${password}@127.0.0.1:${port}/${database}`;

const docker = (args: readonly string[]) => {
  const run = spawnSync("docker", args, { encoding: "utf8" });
  return {
    ok: run.status === 0,
    out: (run.stdout ?? "").trim(),
    err: (run.stderr ?? "").trim(),
  };
};

const processAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as { code?: string }).code === "EPERM";
  }
};

export const removedOrMissing = (result: { ok: boolean; err: string }) =>
  result.ok || result.err.includes("No such container");

const remove = (name: string) =>
  removedOrMissing(docker(["rm", "--force", "--volumes", name]));

function sweep(host: string): void {
  const listed = docker([
    "ps",
    "--all",
    "--filter",
    `label=${ownerLabel}`,
    "--format",
    `{{.Names}} {{.Label "${ownerLabel}"}}`,
  ]);
  for (const name of staleContainers(
    listed.out.split("\n"),
    host,
    processAlive,
  )) {
    console.error(
      remove(name)
        ? `Removed ${name}, left by a test run that no longer runs`
        : `Could not remove ${name}, left by a test run that no longer runs`,
    );
  }
}

async function waitReady(name: string, ms: number): Promise<boolean> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    // Over TCP: the image's first start answers on its socket before the
    // final server listens on the port.
    const ready = docker([
      "exec",
      name,
      "pg_isready",
      "--host",
      "127.0.0.1",
      "--username",
      "quatilo",
      "--dbname",
      "quatilo",
    ]);
    if (ready.ok) return true;
    await Bun.sleep(200);
  }
  return false;
}

/** Starts the container and returns its URL, or a reason it could not. */
async function start(
  name: string,
  owner: string,
  registered: () => void,
): Promise<{ url: string } | { problem: string }> {
  const password = randomBytes(24).toString("hex");
  registered();
  const started = docker([
    "run",
    "--detach",
    "--name",
    name,
    "--label",
    `${ownerLabel}=${owner}`,
    "--env",
    "POSTGRES_USER=quatilo",
    "--env",
    `POSTGRES_PASSWORD=${password}`,
    "--env",
    "POSTGRES_DB=quatilo",
    "--publish",
    "127.0.0.1::5432",
    "--tmpfs",
    "/var/lib/postgresql/data",
    postgresImage(),
    "-c",
    "fsync=off",
    "-c",
    "synchronous_commit=off",
    "-c",
    "full_page_writes=off",
  ]);
  if (!started.ok) return { problem: `docker run failed: ${started.err}` };
  const port = docker(["port", name, "5432/tcp"]).out.split("\n")[0] ?? "";
  const hostPort = port.slice(port.lastIndexOf(":") + 1);
  if (!/^\d+$/.test(hostPort))
    return { problem: "Docker gave no port for the database" };
  if (!(await waitReady(name, 60_000)))
    return { problem: "PostgreSQL did not become ready within a minute" };
  const url = databaseUrlFor(password, hostPort);
  try {
    await initialize(url);
  } catch (error) {
    return { problem: `Could not initialize ${name}: ${String(error)}` };
  }
  return { url };
}

async function initialize(url: string, data?: string): Promise<void> {
  const sql = postgres(url, {
    max: 1,
    connect_timeout: 5,
    onnotice: () => {},
    ...(data === undefined
      ? {}
      : { path: join(dirname(data), `.s.PGSQL.${new URL(url).port}`) }),
  });
  try {
    await prepareDatabase(sql, undefined, undefined, { coordinated: true });
  } finally {
    await sql.end({ timeout: 5 });
  }
}

type Signal = "SIGINT" | "SIGTERM" | "SIGHUP";
const signals: readonly Signal[] = ["SIGINT", "SIGTERM", "SIGHUP"];
const exitCodeOf = (signal: Signal) => (signal === "SIGINT" ? 130 : 143);

/** `--databases <n>` before the command: how many databases, one per test worker. */
export function parseArgs(
  args: readonly string[],
): Readonly<{ databases: number; command: string[] }> | null {
  if (args[0] !== "--databases") return { databases: 1, command: [...args] };
  const databases = Number(args[1]);
  if (!Number.isInteger(databases) || databases < 1) return null;
  return { databases, command: args.slice(2) };
}

/** The command and environment the suite runs with on these databases. */
export function suiteRun(
  command: readonly string[],
  urls: readonly string[],
): Readonly<{ command: string[]; env: Record<string, string> }> {
  const env: Record<string, string> = {
    DATABASE_URL: urls[0] ?? "",
  };
  if (urls.length < 2) return { command: [...command], env };
  env.QUATILO_TEST_DATABASE_URLS = urls.join(" ");
  return { command: [...command, `--parallel=${urls.length}`], env };
}

async function main(args: string[]): Promise<number> {
  const databaseSuite = args[0] === "--db-suite";
  if (databaseSuite && args.length !== 1) {
    console.error("test:integration:db runs the entire database subset");
    return 2;
  }
  const parsed = parseArgs(
    databaseSuite
      ? ["--databases", "4", "bun", "test", ...databaseIntegrationFiles]
      : args,
  );
  if (parsed === null || parsed.command.length === 0) {
    console.error(
      "usage: bun scripts/test-database.ts [--databases <n>] <command...>",
    );
    return 2;
  }
  const host = hostname();
  const names: string[] = [];
  const localClusters: Array<() => boolean> = [];
  let child: ReturnType<typeof Bun.spawn> | null = null;
  let stoppedBy: Signal | null = null;
  // True when nothing is left; a container Docker did not remove is named.
  const cleanUp = () => {
    let clean = true;
    for (const stop of [...localClusters]) {
      if (stop()) localClusters.splice(localClusters.indexOf(stop), 1);
      else clean = false;
    }
    for (const name of [...names]) {
      if (remove(name)) names.splice(names.indexOf(name), 1);
      else {
        console.error(
          `Test database: could not remove ${name}; remove it by hand`,
        );
        process.exitCode = 1;
      }
    }
    return clean && names.length === 0;
  };
  const handleStop = (signal: Signal) => {
    stoppedBy = signal;
    child?.kill(signal);
  };
  const handlers = signals.map((signal) => {
    const handler = () => handleStop(signal);
    process.on(signal, handler);
    return { signal, handler };
  });
  try {
    if (docker(["info", "--format", "{{.ServerVersion}}"]).ok) {
      sweep(host);
      const wanted = Array.from(
        { length: parsed.databases },
        () => `quatilo-test-db-${randomBytes(4).toString("hex")}`,
      );
      const started = await Promise.all(
        wanted.map((name) =>
          start(name, ownerOf(host, process.pid), () => names.push(name)),
        ),
      );
      const problem = started.find((s) => "problem" in s);
      if (problem !== undefined && "problem" in problem) {
        console.error(`Test database: ${problem.problem}`);
        return 1;
      }
      const urls = started.map((s) => ("url" in s ? s.url : ""));
      console.error(
        `Test database: ${wanted.map((name, i) => `${name} on ${new URL(urls[i] ?? "").host}`).join(", ")}, removed when the command ends`,
      );
      return await runTests(parsed.command, urls, {});
    }
    if (!databaseSuite) {
      console.error(
        "Test database: Docker does not answer; start it (colima start on macOS)",
      );
      return 1;
    }
    const startLocal = nativePostgres();
    const clusters = Array.from({ length: parsed.databases }, () =>
      startLocal((stop) => localClusters.push(stop)),
    );
    const urls = clusters.map(({ password, port }) =>
      databaseUrlFor(password, port, "postgres"),
    );
    await Promise.all(
      clusters.map(({ data }, index) => initialize(urls[index] ?? "", data)),
    );
    console.error(
      `Test database: ${clusters.length} disposable local PostgreSQL 17 clusters`,
    );
    return await runTests(
      parsed.command,
      urls,
      Object.fromEntries(clusters.map(({ port, data }) => [port, data])),
    );
  } finally {
    try {
      if (!cleanUp() && !cleanUp()) process.exitCode = 1;
    } finally {
      for (const { signal, handler } of handlers) process.off(signal, handler);
    }
  }

  async function runTests(
    command: readonly string[],
    urls: string[],
    nativeDirectories: Record<string, string>,
  ) {
    if (stoppedBy !== null) return exitCodeOf(stoppedBy);
    const run = suiteRun(command, urls);
    child = Bun.spawn(run.command, {
      stdio: ["inherit", "inherit", "inherit"],
      env: {
        ...process.env,
        ...run.env,
        QUATILO_TEST_DATABASE_URLS: urls.join(" "),
        QUATILO_TEST_DATABASE_DIRECTORIES: JSON.stringify(nativeDirectories),
      },
    });
    const code = await child.exited;
    const clean = cleanUp();
    if (stoppedBy !== null) return exitCodeOf(stoppedBy);
    return clean ? code : code || 1;
  }
}

async function run(args: string[]) {
  const started = performance.now();
  const status = await main(args);
  process.exitCode = status || process.exitCode || 0;
  if (args[0] === "--db-suite") {
    const seconds = (performance.now() - started) / 1000;
    console.log(
      `Database integration: ${seconds.toFixed(1)} s of a 480 s budget`,
    );
    if (seconds > 480) process.exitCode = 1;
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const simulation = args[0] === "--queue";
  try {
    using _queue =
      simulation || args[0] === "--db-suite"
        ? await enterIntegrationQueue()
        : undefined;
    await run(simulation ? args.slice(1) : args);
  } catch (error) {
    console.error(`Test database: ${String(error)}`);
    process.exitCode = 1;
  }
  process.exit(process.exitCode ?? 0);
}
