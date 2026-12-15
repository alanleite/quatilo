// The `runner` command (contracts/cli.md): parses the arguments, reads and
// validates the configuration and the step request, checks the folders and
// the workspace before anything starts, turns SIGINT and SIGTERM into the
// run's cancellation (research R9), composes the adapters and maps how the
// run ended to exit codes 0 to 3. Standard output carries only run events;
// every message goes to standard error.
import { spawnSync } from "node:child_process";
import {
  accessSync,
  constants as fsConstants,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { hostname } from "node:os";
import { dirname, join, resolve } from "node:path";
import { type ServiceFile, validateServices } from "@quatilo/contracts";
import { postgresFactStore } from "@quatilo/fact-log";
import {
  createTokenProvider,
  signAppJwt,
  trustedApi,
} from "@quatilo/github-auth";
import { postgresWorkStore } from "@quatilo/work-queue";
import { load as loadYaml } from "js-yaml";
import postgres from "postgres";
import { createDiskRunFolders } from "./adapters/disk-run-folders.ts";
import { createDockerContainers } from "./adapters/docker-containers.ts";
import { createFileNameLocks } from "./adapters/file-name-locks.ts";
import { createFolderContentStore } from "./adapters/folder-content-store.ts";
import { createGitRepositories } from "./adapters/git-repositories.ts";
import { createGitHubCodeHost } from "./adapters/github-code-host.ts";
import { createLocalWorkSource } from "./adapters/local-work-source.ts";
import { createLocalControl } from "./adapters/local-control.ts";
import { createOpenCodeSession } from "./adapters/opencode-session.ts";
import { createPostgresContentStore } from "./adapters/postgres-content-store.ts";
import { createPostgresRunEvents } from "./adapters/postgres-run-events.ts";
import { createPostgresWorkSource } from "./adapters/postgres-work-source.ts";
import { createStdoutRunEvents } from "./adapters/stdout-run-events.ts";
import { systemClock } from "./adapters/system-clock.ts";
import { uuidIds } from "./adapters/uuid-ids.ts";
import { cleanUp } from "./app/clean-up.ts";
import { type CodePorts, type RunPorts, runStep } from "./app/run-step.ts";
import { type ServePorts, serve, type WorkspaceCheck } from "./app/serve.ts";
import { type Cancellation, cancellationFrom } from "./domain/cancellation.ts";
import {
  commitAuthor,
  gitVersionProblem,
  isInside,
  mountProblems,
  type Service,
} from "./domain/code.ts";
import {
  type CommandArguments,
  type CommandEnd,
  exitCode,
  isArgumentsRefused,
  parseArguments,
  parseServeArguments,
  usage,
} from "./domain/command.ts";
import {
  isConfigRefused,
  type RunnerConfig,
  validateConfig,
} from "./domain/config.ts";
import {
  type RunnerCommand,
  type RunnerOwner,
  runnerName,
} from "./domain/identity.ts";
import {
  isRequestRefused,
  type StepRequest,
  validateRequest,
} from "./domain/request.ts";

declare const QUATILO_BUNDLED: boolean | undefined;
const repository =
  typeof QUATILO_BUNDLED !== "undefined" && QUATILO_BUNDLED
    ? dirname(process.execPath)
    : resolve(import.meta.dir, "../../..");

const refused = (problems: readonly string[]): CommandEnd => ({
  kind: "refused",
  problems,
});

const reasonOf = (error: unknown): string => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : String(error);
};

const isFolder = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

/** Whether anything, a dangling link included, has this name. */
const taken = (path: string): boolean => {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    return (error as { code?: string }).code !== "ENOENT";
  }
};

/**
 * The configuration, and this process's owner: the name from the
 * configuration or the hostname, and a new instance (spec 006, FR-001 to
 * FR-003).
 */
function readConfig(
  path: string,
  command: RunnerCommand,
): Readonly<
  { config: RunnerConfig; owner: RunnerOwner } | { problems: readonly string[] }
> {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    return {
      problems: [`--config ${path} cannot be read as JSON: ${reasonOf(error)}`],
    };
  }
  const config = validateConfig(raw);
  if (isConfigRefused(config))
    return { problems: config.problems.map((p) => `configuration ${p}`) };
  // FR-002: the runs folder and the credentials folder exist.
  const named = runnerName(config.name, hostname());
  const problems = [
    ...("problems" in named
      ? named.problems.map((p) => `configuration ${p}`)
      : []),
    ...(isFolder(config.runsFolder)
      ? []
      : [`configuration runsFolder: ${config.runsFolder} is not a folder`]),
    ...(isFolder(config.credentialsFolder)
      ? []
      : [
          `configuration credentialsFolder: ${config.credentialsFolder} is not a folder`,
        ]),
    ...codeConfigProblems(config),
  ];
  if (problems.length > 0 || "problems" in named) return { problems };
  return {
    config,
    owner: { name: named.name, instance: uuidIds.next(), command },
  };
}

/** A path with its links resolved, or the path itself when it cannot be. */
const real = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/**
 * Spec 015, FR-021 and FR-022: the token file is a readable file and the
 * cache a folder, neither inside the runs or credentials folder, and the
 * machine's Git is recent enough. The workspace is checked with the command.
 */
function codeConfigProblems(config: RunnerConfig): readonly string[] {
  const code = config.code;
  if (code === undefined) return [];
  const credentialFile =
    "app" in code ? code.app.privateKeyFile : code.tokenFile;
  const readable = (() => {
    try {
      accessSync(credentialFile, fsConstants.R_OK);
      return isFile(credentialFile);
    } catch {
      return false;
    }
  })();
  const version = spawnSync("git", ["--version"], { encoding: "utf8" });
  const git =
    version.status === 0
      ? gitVersionProblem(version.stdout)
      : "the machine has no git command; code sessions need Git 2.32 or later";
  return [
    ...(readable
      ? []
      : [
          `configuration code credential file: ${credentialFile} is not a readable file`,
        ]),
    ...(isFolder(code.cacheFolder)
      ? []
      : [
          `configuration code.cacheFolder: ${code.cacheFolder} is not a folder`,
        ]),
    ...mountProblems({
      tokenFile: real(credentialFile),
      cacheFolder: real(code.cacheFolder),
      runsFolder: real(config.runsFolder),
      mounted: {
        "runs folder": real(config.runsFolder),
        "credentials folder": real(config.credentialsFolder),
      },
    }),
    ...("app" in code && !trustedApi(code.apiUrl)
      ? [
          "configuration code.apiUrl: App authentication requires GitHub or a loopback stand-in",
        ]
      : []),
    ...(git === null ? [] : [`configuration code: ${git}`]),
  ];
}

/** Spec 015, FR-021: neither the token file nor the cache lies inside the workspace. */
function codeWorkspaceProblems(
  config: RunnerConfig,
  workspace: string,
): readonly string[] {
  if (config.code === undefined) return [];
  const credentialFile = real(
    "app" in config.code
      ? config.code.app.privateKeyFile
      : config.code.tokenFile,
  );
  return [
    ...mountProblems({
      tokenFile: credentialFile,
      cacheFolder: real(config.code.cacheFolder),
      runsFolder: real(config.runsFolder),
      mounted: { workspace: real(workspace) },
    }),
    ...("app" in config.code && isInside(credentialFile, real(repository))
      ? [
          "configuration code.app.privateKeyFile lies inside the Quatilo repository",
        ]
      : []),
  ];
}

/** The workspace's `services/`, each `.yaml` or `.yml` file parsed and the folder validated (spec 015). */
function readServices(
  workspace: string,
): Readonly<
  { services: readonly Service[] } | { problems: readonly string[] }
> {
  const folder = join(workspace, "services");
  if (!isFolder(folder)) return { services: [] };
  const files: ServiceFile[] = [];
  const problems: string[] = [];
  for (const name of readdirSync(folder).toSorted()) {
    if (!/\.ya?ml$/.test(name)) continue;
    try {
      files.push({
        file: `services/${name}`,
        value: loadYaml(readFileSync(join(folder, name), "utf8")),
      });
    } catch (error) {
      problems.push(`services/${name}: ${reasonOf(error)}`);
    }
  }
  if (problems.length > 0) return { problems };
  const read = validateServices(files);
  return read.kind === "services"
    ? { services: read.services }
    : { problems: read.problems };
}

/** The skill and `.gitignore` checks, and a code request's services (spec 015, research R13). */
function checkWorkspace(
  workspace: string,
  request: StepRequest,
): WorkspaceCheck {
  const problems = workspaceProblems(workspace, request);
  if (request.code === undefined && request.readCode === undefined)
    return { problems };
  const services = readServices(workspace);
  if ("problems" in services)
    return {
      problems: [
        ...problems,
        ...services.problems.map((p) => `the workspace's ${p}`),
      ],
    };
  return { problems, services: services.services };
}

/** Git and the code host, when the configuration enables code sessions. */
function codePorts(config: RunnerConfig, owner: RunnerOwner): CodePorts | null {
  if (config.code === undefined) return null;
  const code = config.code;
  const auth =
    "app" in code
      ? {
          credential: createTokenProvider({
            appId: code.app.appId,
            installationId: code.app.installationId,
            apiUrl: code.apiUrl,
            now: Date.now,
            sign: () =>
              signAppJwt(code.app.appId, code.app.privateKeyFile, Date.now()),
          }),
        }
      : { tokenFile: code.tokenFile };
  return {
    repositories: createGitRepositories({
      cacheFolder: code.cacheFolder,
      apiUrl: code.apiUrl,
      ...auth,
      author: commitAuthor(owner.name),
    }),
    codeHost: createGitHubCodeHost({
      apiUrl: code.apiUrl,
      ...auth,
    }),
  };
}

/** FR-003: the folders exist and `--out` does not. */
function pathProblems(args: CommandArguments): readonly string[] {
  return [
    ...(isFolder(args.workspace)
      ? []
      : [`--workspace ${args.workspace} is not a folder`]),
    // Docker reads a mount as comma-separated options (container-spec.ts).
    ...(args.workspace.includes(",")
      ? [`--workspace ${args.workspace} must not contain a comma`]
      : []),
    ...(isFolder(args.store) ? [] : [`--store ${args.store} is not a folder`]),
    ...(isFolder(dirname(args.out))
      ? []
      : [`--out ${args.out}: its folder does not exist`]),
    ...(taken(args.out) ? [`--out ${args.out} already exists`] : []),
  ];
}

/** FR-005: the skill exists in the workspace, and `.opencode/` holds a `.gitignore`. */
function workspaceProblems(
  workspace: string,
  request: StepRequest,
): readonly string[] {
  const opencode = join(workspace, ".opencode");
  const skill = join(opencode, "skills", request.session.skill, "SKILL.md");
  return [
    ...(isFile(skill)
      ? []
      : [
          `the skill ${request.session.skill} is not in the workspace: ${skill} is missing`,
        ]),
    ...(isFile(join(opencode, ".gitignore"))
      ? []
      : [
          `the workspace has no .opencode/.gitignore; OpenCode needs it on the read-only workspace`,
        ]),
  ];
}

async function command(
  argv: readonly string[],
  cancellation: Cancellation,
): Promise<CommandEnd> {
  const parsed = parseArguments(argv);
  if (isArgumentsRefused(parsed)) return refused([...parsed.problems, usage]);
  const args: CommandArguments = {
    ...parsed,
    config: resolve(parsed.config),
    step: resolve(parsed.step),
    workspace: resolve(parsed.workspace),
    store: resolve(parsed.store),
    out: resolve(parsed.out),
  };

  const read = readConfig(args.config, "run-step");
  if ("problems" in read) return refused(read.problems);
  const valid = read.config;
  const owner = read.owner;

  const paths = [
    ...pathProblems(args),
    ...codeWorkspaceProblems(valid, args.workspace),
  ];
  if (paths.length > 0) return refused(paths);

  const workSource = createLocalWorkSource({ step: args.step, out: args.out });
  const claim = await workSource.next(cancellation.signal);
  if (claim === "cancelled")
    return refused(["cancelled before the step was read"]);
  const step = claim.step;
  if (step.kind === "unreadable") return refused([`--step ${step.reason}`]);
  const request = validateRequest(step.raw, valid);
  if (isRequestRefused(request))
    return refused(request.problems.map((p) => `step request ${p}`));

  const workspace = checkWorkspace(args.workspace, request);
  if (workspace.problems.length > 0) return refused(workspace.problems);

  const clock = systemClock;
  const ports: RunPorts = {
    workSource,
    contentStore: createFolderContentStore(args.store),
    runFolders: createDiskRunFolders({
      runsFolder: valid.runsFolder,
      runsAtOnce: valid.runsAtOnce,
      clock,
      owner,
    }),
    containers: createDockerContainers(),
    agentSession: createOpenCodeSession(),
    runEvents: createStdoutRunEvents(),
    clock,
    ids: uuidIds,
    code: codePorts(valid, owner),
  };
  return runStep({
    ...(workspace.services === undefined
      ? {}
      : { services: workspace.services }),
    ports,
    config: valid,
    request,
    workspace: args.workspace,
    user: processUser(),
    owner,
    claim,
    keep: args.keep,
    cancellation,
  });
}

const isPostgresUrl = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === "postgres:" || parsed.protocol === "postgresql:") &&
      parsed.hostname !== ""
    );
  } catch {
    return false;
  }
};

/**
 * Where every Runner of the machine keeps its name lock: a fixed folder,
 * never the per-user temporary folder, so every process sharing the
 * machine's Docker meets the same lock (spec 006, research R2).
 */
const nameLocksFolder = "/tmp";

const processUser = () => ({
  uid: process.getuid?.() ?? 0,
  gid: process.getgid?.() ?? 0,
});

/**
 * `runner serve` (spec 005, contracts/cli.md): checks its arguments, its
 * configuration, the workspace and DATABASE_URL (exit 2), waits for
 * PostgreSQL, then takes work until SIGINT or SIGTERM (exit 0).
 */
async function serveCommand(
  argv: readonly string[],
  stop: Cancellation,
  validating: boolean,
  drain: AbortController,
  force: () => void,
): Promise<0 | 2> {
  const parsed = parseServeArguments(argv);
  const refuse = (problems: readonly string[]): 2 => {
    for (const p of problems) console.error(p);
    return 2;
  };
  if (isArgumentsRefused(parsed)) return refuse([...parsed.problems, usage]);
  const read = readConfig(resolve(parsed.config), "serve");
  if ("problems" in read)
    return refuse(
      validating
        ? read.problems.map(
            (problem) => `${resolve(parsed.config)}: ${problem}`,
          )
        : read.problems,
    );
  const config = read.config;
  const owner = read.owner;
  const workspace = resolve(parsed.workspace);
  const url = process.env.DATABASE_URL ?? "";
  const problems = [
    ...(isFolder(workspace)
      ? []
      : [`--workspace ${workspace} is not a folder`]),
    ...(workspace.includes(",")
      ? [`--workspace ${workspace} must not contain a comma`]
      : []),
    ...(isFile(join(workspace, ".opencode", ".gitignore"))
      ? []
      : [
          "the workspace has no .opencode/.gitignore; OpenCode needs it on the read-only workspace",
        ]),
    ...codeWorkspaceProblems(config, workspace),
    ...(validating
      ? []
      : url === ""
        ? ["DATABASE_URL is not set; see .env.example"]
        : isPostgresUrl(url)
          ? []
          : ["DATABASE_URL is not a postgres:// or postgresql:// URL"]),
  ];
  if (problems.length > 0) return refuse(problems);
  if (validating) return 0;

  // Spec 006, FR-004: one serve per name on the machine, before anything else.
  const locked = await createFileNameLocks({ folder: nameLocksFolder }).hold(
    owner.name,
  );
  if (locked !== "held")
    return refuse([
      locked === "taken"
        ? `another runner serve named ${owner.name} runs on this machine`
        : `the name lock ${nameLocksFolder}/quatilo-runner-${owner.name}.lock cannot be used: it must be a writable file of this user, not a link`,
    ]);
  const control = createLocalControl();
  let hold = false;
  let status: "active" | "drained" | "fenced" = "active";
  if (
    parsed.control !== undefined &&
    (await control.listen(
      parsed.control,
      (mode) => {
        if (mode === "drain" || mode === "hold") {
          if (mode === "hold") hold = true;
          drain.abort();
        } else {
          console.error("runner cancelling active attempts for forced upgrade");
          force();
        }
      },
      () => status,
    )) !== "listening"
  )
    return refuse([`--control ${parsed.control} cannot be used safely`]);
  try {
    const report = (message: string) => console.error(message);
    report(`runner ${owner.name}, instance ${owner.instance}`);
    if (parsed.control !== undefined) {
      const fence = await control.fence(parsed.control, { action: "read" });
      if (fence === "unavailable")
        return refuse([
          `--control ${parsed.control} fence cannot be read safely`,
        ]);
      if (fence === "held") {
        status = "fenced";
        report("runner held for upgrade");
        await stop.wait;
        return 0;
      }
    }
    const containers = createDockerContainers();
    const clock = systemClock;
    const runFolders = createDiskRunFolders({
      runsFolder: config.runsFolder,
      runsAtOnce: config.runsAtOnce,
      clock,
      owner,
    });
    // FR-010: what an earlier serve of this name left, before the database.
    await cleanUp({ containers, runFolders, name: owner.name, report });

    const sql = postgres(url, {
      max: config.runsAtOnce * 3 + 2,
      connect_timeout: 5,
      onnotice: () => {},
    });
    // FR-021: an unreachable database is waited for, never a reason to exit.
    for (
      let waitMs = config.pollSeconds * 1000;
      !stop.requested() && !drain.signal.aborted;
    ) {
      try {
        await sql`select 1`;
        break;
      } catch (error) {
        report(
          `PostgreSQL does not answer, retrying in ${waitMs} ms: ${reasonOf(error)}`,
        );
        await systemClock.sleep(
          waitMs,
          AbortSignal.any([stop.signal, drain.signal]),
        );
        waitMs = Math.min(waitMs * 2, 30_000);
      }
    }
    const facts = postgresFactStore(sql);
    const work = postgresWorkStore(sql);
    const stdout = createStdoutRunEvents();
    const ports: ServePorts = {
      workSource: createPostgresWorkSource({
        work,
        facts,
        identity: owner,
        clock,
        ids: uuidIds,
        leaseMs: config.leaseSeconds * 1000,
        attemptLimit: config.attemptLimit,
        pollMs: config.pollSeconds * 1000,
        report,
      }),
      runEventsFor: (claim) =>
        claim.item === null
          ? stdout
          : createPostgresRunEvents({
              facts,
              item: { id: claim.item.id, flowRun: claim.item.flowRun ?? "" },
              recorder: owner.name,
              echo: stdout,
              report,
            }),
      contentStore: createPostgresContentStore(sql),
      runFolders,
      containers,
      agentSession: createOpenCodeSession(),
      clock,
      ids: uuidIds,
      code: codePorts(config, owner),
    };
    await serve({
      ports,
      config,
      workspace,
      user: processUser(),
      owner,
      stop,
      drain: cancellationFrom(drain.signal),
      waitAfterDrain: async () => {
        if (!hold) return;
        status = "drained";
        await stop.wait;
      },
      checkWorkspace: async (request) => checkWorkspace(workspace, request),
      report,
    });
    await sql.end({ timeout: 5 });
    return 0;
  } finally {
    await control.close();
  }
}

export async function main(argv: readonly string[]): Promise<number> {
  const controller = new AbortController();
  const drain = new AbortController();
  // A signal cancels the run; later signals change nothing, so cleanup and
  // the result are never skipped (FR-025). With a listener, Bun no longer
  // ends the process on SIGINT or SIGTERM, and every docker command runs in
  // its own process group, so a terminal's Ctrl-C never reaches a cleanup.
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.on(signal, () => controller.abort());
  if (argv[0] === "serve" || argv[0] === "validate") {
    try {
      const validating = argv[0] === "validate";
      return await serveCommand(
        validating ? ["serve", ...argv.slice(1)] : argv,
        cancellationFrom(controller.signal),
        validating,
        drain,
        () => controller.abort(),
      );
    } catch (error) {
      console.error(`the Runner stopped on a defect: ${reasonOf(error)}`);
      return 1;
    }
  }
  try {
    const end = await command(argv, cancellationFrom(controller.signal));
    if (end.kind === "refused") for (const p of end.problems) console.error(p);
    if (end.kind !== "refused" && end.kept !== undefined)
      console.error(`the run folder is kept at ${end.kept}`);
    if (end.kind === "written" && end.defect !== undefined)
      console.error(`the run failed on a defect: ${end.defect}`);
    if (end.kind !== "refused" && end.folderLeft !== undefined)
      console.error(`the run folder could not be deleted: ${end.folderLeft}`);
    if (end.kind === "not-written")
      console.error(`the result could not be written: ${end.reason}`);
    return exitCode(end);
  } catch (error) {
    // Exit code 1 always means a written result; anything left is a 3.
    console.error(`the Runner stopped on a defect: ${reasonOf(error)}`);
    return 3;
  }
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
