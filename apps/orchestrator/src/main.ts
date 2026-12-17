// The `orchestrator` command: `serve` runs the fact reader `orchestrator`,
// which starts execution runs from listeners and ends session steps, and the
// merge watcher, which follows every run in its merge step, then every pull
// request an execution run opened until it merges or closes, which the
// reader `orchestrator-pull-requests` lists from the whole log. It composes the
// adapters with DATABASE_URL, which names the components' database user, and
// the workspace folder. Nobody calls it: it has no port.
import { statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  createReader,
  isReaderStopped,
  postgresFactStore,
  systemClock as readerClock,
} from "@quatilo/fact-log";
import postgres, { type Sql, type TransactionSql } from "postgres";
import { createCapabilityPlugins } from "./adapters/capability-plugins.ts";
import { pluginWorker } from "./adapters/plugin-worker.ts";
import { createFolderWorkspace } from "./adapters/folder-workspace.ts";
import { createGitHubCodeHost } from "./adapters/github-code-host.ts";
import { createGitHubSettings } from "./adapters/github-settings.ts";
import { createLogFacts } from "./adapters/log-facts.ts";
import { createPostgresContent } from "./adapters/postgres-content.ts";
import { createPostgresOrchestratorStore } from "./adapters/postgres-orchestrator-store.ts";
import { createQueueWorkRequests } from "./adapters/queue-work-requests.ts";
import { systemClock } from "./adapters/system-clock.ts";
import { uuidIds } from "./adapters/uuid-ids.ts";
import type { OrchestratorPorts } from "./app/context.ts";
import { type FactRead, handleFact } from "./app/handle-fact.ts";
import { handleLaunchFact, launchReaderName } from "./app/managed-launch.ts";
import { validateWorkspace } from "./app/validate-workspace.ts";
import { watchLaunchAlerts, watchLaunches } from "./app/watch-launches.ts";
import {
  followPullRequests,
  handlePullRequestFact,
  type PullRequestFact,
  pullRequestReaderName,
} from "./app/follow-pull-requests.ts";
import { watchMerges } from "./app/watch-merges.ts";
import { isArgumentsRefused, parseCommand, usage } from "./domain/command.ts";
import { type FactReadRefused, isFactReadRefused } from "./domain/facts.ts";
import {
  defaultOptions,
  isProblems,
  parseEnv,
  parseOptions,
} from "./domain/workspace.ts";

export const readerName = "orchestrator";

declare const QUATILO_BUNDLED: boolean | undefined;
const bundled = typeof QUATILO_BUNDLED !== "undefined" && QUATILO_BUNDLED;
const repository = bundled
  ? dirname(process.execPath)
  : resolve(import.meta.dir, "../../..");

const reasonOf = (error: unknown): string => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : String(error);
};

function reportRefusal(failure: FactReadRefused) {
  console.error(
    `the fact reader stopped at fact ${failure.fact.order} (${failure.fact.id ?? "unknown"}, ${failure.fact.type ?? "unknown"}, version ${failure.fact.version ?? "unknown"}): ${failure.refusal.category}`,
  );
}

const isFolder = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

function databaseUrlProblems(url: string): string[] {
  if (url === "")
    return ["DATABASE_URL is not set; it names the components' database user"];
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
): OrchestratorPorts<TransactionSql> {
  const folder = createFolderWorkspace(workspace);
  const settings = createGitHubSettings({
    workspace,
    repository,
    read: async () => {
      const [options, env] = await Promise.all([
        folder.options(),
        folder.env(),
      ]);
      const parsed = parseOptions(options);
      return {
        apiUrl: isProblems(parsed)
          ? defaultOptions.codeHostApiUrl
          : parsed.codeHostApiUrl,
        problem:
          typeof env === "object" && env !== null
            ? ".env cannot be read"
            : isProblems(parsed)
              ? `orchestrator.yaml is invalid: ${parsed.problems.join("; ")}`
              : null,
        env: typeof env === "string" ? parseEnv(env) : {},
      };
    },
  });
  return {
    store: createPostgresOrchestratorStore(sql),
    work: createQueueWorkRequests(sql),
    facts: createLogFacts(sql),
    content: createPostgresContent(sql),
    workspace: folder,
    codeHost: createGitHubCodeHost(settings),
    clock: systemClock,
    ids: uuidIds,
    report: (line) => console.error(line),
  };
}

async function pollSeconds(
  ports: OrchestratorPorts<TransactionSql>,
): Promise<number> {
  const parsed = parseOptions(await ports.workspace.options());
  return isProblems(parsed)
    ? defaultOptions.mergePollSeconds
    : parsed.mergePollSeconds;
}

export async function serve(
  workspace: string,
  sql: Sql,
  clock = systemClock,
): Promise<number> {
  const existing = { ...composePorts(sql, workspace), clock };
  const env = await existing.workspace.env();
  if (env !== null && typeof env !== "string") {
    console.error(".env cannot be read");
    return 2;
  }
  const capabilities = await createCapabilityPlugins(
    workspace,
    env === null ? {} : parseEnv(env),
    clock,
    async () => {
      try {
        return parseEnv(await readFile(join(workspace, ".env"), "utf8"));
      } catch (error) {
        if ((error as { code?: string }).code === "ENOENT") return {};
        throw error;
      }
    },
  );
  const ports = { ...existing, capabilities };
  const position = await ports.facts.startAtEnd(readerName);
  const reader = createReader(postgresFactStore(sql), readerClock, {
    name: readerName,
    handle: (fact, tx) =>
      handleFact(ports, fact as unknown as FactRead, tx as TransactionSql),
  });
  const launchReader = createReader(postgresFactStore(sql), readerClock, {
    name: launchReaderName,
    handle: (fact, tx) => handleLaunchFact(ports, fact, tx),
  });
  const pullRequestReader = createReader(postgresFactStore(sql), readerClock, {
    name: pullRequestReaderName,
    handle: (fact, tx) =>
      handlePullRequestFact(
        ports,
        fact as unknown as PullRequestFact,
        tx as TransactionSql,
      ),
  });
  console.error(
    `the Orchestrator reads facts after ${position}, watches merges and follows pull requests, on the workspace ${workspace}`,
  );
  let stopping = false;
  const stopped = new Promise<number>((done) => {
    for (const signal of ["SIGINT", "SIGTERM"] as const)
      process.on(signal, () => {
        stopping = true;
        done(0);
      });
  });
  const watching = (async () => {
    while (!stopping) {
      try {
        const result = await watchMerges(ports);
        if (isFactReadRefused(result)) {
          reportRefusal(result);
          return 1;
        }
      } catch (error) {
        console.error(`the merge watcher met a defect: ${reasonOf(error)}`);
      }
      try {
        await followPullRequests(ports);
      } catch (error) {
        console.error(
          `following pull requests met a defect: ${reasonOf(error)}`,
        );
      }
      const wait =
        (await pollSeconds(ports).catch(
          () => defaultOptions.mergePollSeconds,
        )) * 1000;
      const until = Date.now() + wait;
      while (!stopping && Date.now() < until)
        await Bun.sleep(Math.min(200, wait));
    }
    return 0;
  })();
  const watchLaunchWork = async (watch: typeof watchLaunches) => {
    while (!stopping) {
      try {
        await watch(ports);
      } catch (error) {
        console.error(`the launch watcher met a defect: ${reasonOf(error)}`);
      }
      if (!stopping) await Bun.sleep(250);
    }
    return 0;
  };
  const watchingLaunches = watchLaunchWork(watchLaunches);
  const watchingAlerts = watchLaunchWork(watchLaunchAlerts);
  const read = (current: typeof reader) =>
    current.run().then((end) => {
      if (isReaderStopped(end)) {
        if (end.reason === "refused" && end.refusal)
          reportRefusal({
            kind: "fact-read-refused",
            fact: end.fact,
            refusal: end.refusal,
          });
        else
          console.error(
            `the fact reader stopped at fact ${end.fact.order} (${end.reason})${"cause" in end ? `: ${reasonOf(end.cause)}` : ""}`,
          );
        return 1;
      }
      return 0;
    });
  const code = await Promise.race([
    stopped,
    read(reader),
    read(launchReader),
    read(pullRequestReader),
    watching,
    watchingLaunches,
    watchingAlerts,
  ]);
  stopping = true;
  await Promise.all([
    reader.stop(),
    launchReader.stop(),
    pullRequestReader.stop(),
    watching,
    watchingLaunches,
    watchingAlerts,
  ]);
  return code;
}

export async function main(argv: readonly string[]): Promise<number> {
  if (argv[0] === "plugin-worker" && bundled) {
    await pluginWorker(argv[1]);
    return 0;
  }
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
    const folder = createFolderWorkspace(workspace);
    const problems = await validateWorkspace(folder);
    const env = await folder.env();
    try {
      await createCapabilityPlugins(
        workspace,
        typeof env === "string" ? parseEnv(env) : {},
        systemClock,
        undefined,
        false,
      );
    } catch (error) {
      problems.push(`plugins/plugins.yaml: ${reasonOf(error)}`);
    }
    for (const problem of problems) console.error(problem);
    return problems.length > 0 ? 2 : 0;
  }
  const url = process.env.DATABASE_URL ?? "";
  const problems = [
    ...(isFolder(workspace)
      ? []
      : [`--workspace ${workspace} is not a folder`]),
    ...databaseUrlProblems(url),
  ];
  if (problems.length > 0) {
    for (const p of problems) console.error(p);
    return 2;
  }
  const sql = postgres(url, { max: 6, connect_timeout: 5, onnotice: () => {} });
  try {
    return await serve(workspace, sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (import.meta.main) {
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (error) {
    console.error(`the Orchestrator stopped on a defect: ${reasonOf(error)}`);
    process.exit(1);
  }
}
