// `quatilo doctor` (specs/093-cli-doctor): each observation of the machine, an
// installation or a workspace becomes one check, with the exact fix of each
// check that is not ok. Nothing here sees the content of a credentials file.
import {
  declaredProviders,
  isModelProblems,
  parseModels,
  providerOf,
} from "@quatilo/contracts";

/** An entry inside a folder, its path relative to the folder with `/` between names. */
export type Entry = Readonly<{
  path: string;
  kind: "file" | "folder" | "link" | "other";
}>;

export type Check = Readonly<{
  status: "ok" | "warning" | "problem";
  subject: string;
  detail: string;
  fix?: string;
}>;

/**
 * What `--data` holds: nothing installed, an unreadable installation, or one
 * with the programs its settings record as services and their ports, null for
 * a program it does not run.
 */
export type InstallationView =
  | Readonly<{ kind: "none" | "invalid" }>
  | Readonly<{
      kind: "installation";
      workspace: string;
      credentials: string;
      services: readonly string[];
      ports: Readonly<{
        studio: number | null;
        database: number;
        web: number | null;
      }>;
    }>;

export type SessionImage =
  | "present"
  | "pulled"
  | "missing"
  | "pull-failed"
  | "docker-missing"
  | "docker-silent";

const ok = (subject: string, detail: string): Check => ({
  status: "ok",
  subject,
  detail,
});
const warning = (subject: string, detail: string, fix: string): Check => ({
  status: "warning",
  subject,
  detail,
  fix,
});
const problem = (subject: string, detail: string, fix: string): Check => ({
  status: "problem",
  subject,
  detail,
  fix,
});

const gib = 1024 ** 3;
export const diskLimits = { problem: 2 * gib, warning: 10 * gib } as const;

export const line = (check: Check): string =>
  `${check.status.padEnd(7)}  ${check.subject}: ${check.detail}${check.fix ? `. Fix: ${check.fix}` : ""}`;

export const exitCode = (checks: readonly Check[]): 0 | 1 =>
  checks.some((check) => check.status === "problem") ? 1 : 0;

export function summary(checks: readonly Check[]): string {
  const count = (status: Check["status"]) =>
    checks.filter((check) => check.status === status).length;
  const problems = count("problem");
  const warnings = count("warning");
  return `${problems} ${problems === 1 ? "problem" : "problems"}, ${warnings} ${warnings === 1 ? "warning" : "warnings"}`;
}

export function installationCheck(
  data: string,
  view: InstallationView,
): Check | null {
  if (view.kind === "none") return null;
  return view.kind === "invalid"
    ? problem(
        "Installation",
        `${data}/installation.json or state.json cannot be read, or is not private to this user`,
        `pass the installation's folder with --data, and keep it owned by this user with mode 700 and its files with mode 600`,
      )
    : ok(
        "Installation",
        `${data} is an installation; its workspace, credentials and ports are checked`,
      );
}

export function dockerCheck(
  version:
    | Readonly<{ kind: "missing" | "silent" }>
    | Readonly<{ kind: "answers"; server: string }>,
): Check {
  if (version.kind === "answers")
    return ok("Docker", `the daemon answers, server version ${version.server}`);
  if (version.kind === "missing")
    return problem(
      "Docker",
      "the docker command is not installed",
      "install Docker Engine on Linux, or Docker Desktop or Colima on macOS, then rerun quatilo doctor",
    );
  return problem(
    "Docker",
    "the Docker daemon does not answer",
    "start Docker (Docker Desktop, `colima start` or `systemctl start docker`), then rerun quatilo doctor",
  );
}

export function diskCheck(path: string, free: number | null): Check {
  if (free === null)
    return warning(
      "Disk",
      `the free space at ${path} cannot be read`,
      `make sure the disk holding ${path} has at least 10 GiB free`,
    );
  const shown = `${(free / gib).toFixed(1)} GiB free at ${path}`;
  if (free < diskLimits.problem)
    return problem(
      "Disk",
      shown,
      "free space on that disk: Quatilo needs at least 2 GiB, and 10 GiB is recommended",
    );
  if (free < diskLimits.warning)
    return warning(
      "Disk",
      shown,
      "free space on that disk: 10 GiB is recommended for the database, its dumps and the logs",
    );
  return ok("Disk", shown);
}

export function portCheck(
  input: Readonly<{
    name: string;
    flag: string;
    port: number;
    host: string;
    free: boolean;
    /** The installation folder whose services use this port, if any. */
    owner: string | null;
  }>,
): Check {
  const subject = `Port ${input.port}`;
  if (input.free)
    return ok(subject, `the ${input.name} port is free on ${input.host}`);
  if (input.owner)
    return ok(
      subject,
      `the ${input.name} port is in use by the installation in ${input.owner}`,
    );
  return problem(
    subject,
    `the ${input.name} port is in use on ${input.host}`,
    `stop the program listening on ${input.port}, or choose another port with ${input.flag} <n>`,
  );
}

/** A problem for each port two services would share, or none. */
export function portSharingChecks(
  ports: readonly Readonly<{ name: string; flag: string; port: number }>[],
): readonly Check[] {
  return ports.flatMap((entry, index) => {
    const first = ports.findIndex((other) => other.port === entry.port);
    if (first === index) return [];
    const other = ports[first] as (typeof ports)[number];
    return [
      problem(
        `Port ${entry.port}`,
        `the ${other.name} and ${entry.name} would both use it`,
        `give them different ports with ${other.flag} and ${entry.flag}`,
      ),
    ];
  });
}

export function imageCheck(image: string, state: SessionImage): Check {
  const subject = "Session image";
  switch (state) {
    case "present":
      return ok(subject, `${image} is present`);
    case "pulled":
      return ok(subject, `${image} was downloaded`);
    case "missing":
      return problem(
        subject,
        `${image} is missing`,
        `run quatilo doctor --pull to download it, or docker pull ${image}`,
      );
    case "pull-failed":
      return problem(
        subject,
        `${image} could not be downloaded`,
        `make sure Docker reaches ghcr.io, then run quatilo doctor --pull again or docker pull ${image}`,
      );
    default:
      return problem(
        subject,
        "cannot be checked while Docker is unavailable",
        "start Docker, then rerun quatilo doctor",
      );
  }
}

/** The line `install` reports when the session image is not ready, or null when it is. */
export function installImageRefusal(
  image: string,
  state: SessionImage,
): string | null {
  switch (state) {
    case "present":
    case "pulled":
      return null;
    case "docker-missing":
      return "Docker is not installed; install Docker Engine on Linux, or Docker Desktop or Colima on macOS, then rerun install";
    case "docker-silent":
      return "Docker does not answer; start it, then rerun install";
    default:
      return `the Runner's session image ${image} could not be downloaded; make sure Docker reaches ghcr.io, run docker pull ${image}, then rerun install`;
  }
}

/** Where the Runner mounts the credentials folder in a session (docs/architecture/runner.md). */
const mounted = /^\{file:\/run\/secrets\/ai-providers\/(.*)\}$/;
const plainName = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * The credentials file of each provider the workspace's default and fallback
 * models use: the one `opencode.json` reads from the mounted folder, or a file
 * named after the provider; null when the name it reads is not a plain file
 * name directly in that folder.
 */
export function credentialFiles(
  models: unknown,
  opencode: unknown,
):
  | readonly Readonly<{ provider: string; file: string | null }>[]
  | Readonly<{ problems: readonly string[] }> {
  const providers = declaredProviders(opencode);
  if (isModelProblems(providers)) return providers;
  const file = parseModels(models, providers);
  if (isModelProblems(file)) return file;
  const settings = (opencode as { provider?: Record<string, unknown> })
    .provider;
  const needed = [
    ...new Set([
      providerOf(file.default.model),
      providerOf(file.fallback.model),
    ]),
  ];
  return needed.map((provider) => {
    const key = (
      settings?.[provider] as { options?: { apiKey?: unknown } } | undefined
    )?.options?.apiKey;
    const match = typeof key === "string" ? mounted.exec(key) : null;
    const file = match ? (match[1] as string) : provider;
    return { provider, file: plainName.test(file) ? file : null };
  });
}

const isEnvironmentName = (path: string) =>
  path.split("/").some((name) => {
    const lower = name.toLowerCase();
    return lower === ".env" || lower.startsWith(".env.");
  });

export function credentialsFolderCheck(
  folder: string,
  entries: readonly Entry[] | null,
): Check {
  const subject = "Credentials folder";
  if (entries === null)
    return problem(
      subject,
      `${folder} is not a readable folder`,
      `create it with mkdir -m 700 ${folder} and put one key file per provider in it`,
    );
  const refused = entries
    .filter((entry) => entry.kind === "link" || isEnvironmentName(entry.path))
    .map((entry) => entry.path);
  return refused.length
    ? problem(
        subject,
        `${folder} holds ${refused.join(", ")}, and the Runner refuses every run while it holds an environment file or a link`,
        `move these entries out of ${folder}; the workspace's own .env stays in the workspace`,
      )
    : ok(subject, `${folder} holds no environment file and no link`);
}

export function credentialCheck(
  folder: string,
  entry: Readonly<{ provider: string; file: string | null }>,
  state: "present" | "empty" | "missing" | "unreadable",
): Check {
  const subject = `Credentials for ${entry.provider}`;
  if (entry.file === null)
    return problem(
      subject,
      "the workspace's opencode.json reads a key file that is not a plain file name in the credentials folder",
      `name a file directly in it, such as {file:/run/secrets/ai-providers/${entry.provider}}`,
    );
  const path = `${folder}/${entry.file}`;
  const fix = `write the ${entry.provider} API key to ${path}`;
  switch (state) {
    case "present":
      return ok(subject, `${path} holds a key`);
    case "empty":
      return problem(subject, `${path} is empty`, fix);
    case "missing":
      return problem(subject, `${path} is missing`, fix);
    default:
      return problem(
        subject,
        `${path} cannot be read`,
        `make ${path} a regular file this user can read`,
      );
  }
}

export const unknownCredentials = (problems: readonly string[]): Check =>
  warning(
    "Credentials",
    `cannot tell which provider keys the workspace needs: ${problems.join("; ")}`,
    "make the workspace's models.yaml and opencode.json valid, then rerun quatilo doctor",
  );

export function workspaceFilesCheck(
  workspace: string,
  found: Readonly<{ folder: boolean; gitignore: boolean; catalog: boolean }>,
): Check {
  const subject = "Workspace";
  if (!found.folder)
    return problem(
      subject,
      `${workspace} is not a folder`,
      "pass the workspace folder with --workspace",
    );
  const missing = [
    ...(found.gitignore ? [] : [".opencode/.gitignore"]),
    ...(found.catalog ? [] : ["catalog.yaml"]),
  ];
  return missing.length
    ? problem(
        subject,
        `${workspace} has no ${missing.join(" and no ")}`,
        `add ${missing.join(" and ")} to the workspace`,
      )
    : ok(subject, `${workspace} has the files quatilo up requires`);
}

const oneLine = (text: string) => {
  const joined = text
    .split("\n")
    .map((part) => part.trim())
    .filter(Boolean)
    .join("; ");
  return joined.length > 2000 ? `${joined.slice(0, 2000)}…` : joined;
};

export function validatorCheck(
  component: string,
  result: Readonly<{ code: number; error: string }>,
): Check {
  const subject = `Workspace for ${component}`;
  return result.code === 0
    ? ok(subject, "passes its validation")
    : problem(
        subject,
        oneLine(result.error) || "validation failed",
        "correct the files and properties named, then rerun quatilo doctor",
      );
}

export const validatorsAbsent = (data: string): Check =>
  warning(
    "Workspace validation",
    "this quatilo has no Studio, Orchestrator and Studio web app programs next to it",
    `run doctor from the extracted bundle, or from an installation: <data>/current/quatilo doctor --data <data>, such as ${data}`,
  );

export function lingerCheck(user: string, linger: boolean | null): Check {
  if (linger)
    return ok(
      "Linger",
      `systemd keeps ${user}'s services running without a login`,
    );
  return warning(
    "Linger",
    linger === null
      ? `cannot tell whether systemd keeps ${user}'s services running without a login`
      : `${user}'s services stop at logout and do not start at boot without a login`,
    `run loginctl enable-linger ${user}`,
  );
}

export function dockerAtLoginCheck(
  found: readonly ("docker-desktop" | "colima")[],
): Check {
  const names = { "docker-desktop": "Docker Desktop", colima: "Colima" };
  return found.length
    ? ok(
        "Docker at login",
        `${found.map((name) => names[name]).join(" and ")} starts Docker when you log in; Quatilo's services also start at login, not at boot`,
      )
    : warning(
        "Docker at login",
        "nothing starts Docker when you log in, so PostgreSQL and the Runner stay down after a restart",
        "turn on Start Docker Desktop when you sign in under Docker Desktop's Settings > General, or run brew services start colima. Quatilo's services start at login, not at boot, so a Mac used as a server also needs automatic login",
      );
}
