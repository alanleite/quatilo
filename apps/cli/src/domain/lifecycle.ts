// What `quatilo status`, `logs` and `uninstall` decide about an installation
// made by `quatilo install` (specs/103-cli-service-lifecycle): each
// observation of a unit, a health URL, the container or the Runner becomes a
// line, and the log files and their rotation follow the recorded services.
import type { UpgradeJournal } from "./release.ts";
import { type ReleasePoint, releaseLabel } from "./version";

/** A unit as its service manager names it, and the file that defines it. */
export type ServiceUnit = Readonly<{ name: string; definition?: string }>;

export type UnitState =
  | Readonly<{ kind: "running"; pid: number }>
  | Readonly<{
      kind:
        | "stopped"
        | "failed"
        | "restarting"
        | "loaded"
        | "missing"
        | "unknown";
    }>;

export type ContainerState =
  | "running"
  | "exited"
  | "created"
  | "paused"
  | "restarting"
  | "removing"
  | "dead"
  | "missing"
  | "unknown";

export type Rotation = "rotated" | "kept" | "missing" | "failed";

export type Check = Readonly<{
  status: "ok" | "warning" | "problem";
  subject: string;
  detail: string;
  fix?: string;
}>;

/** What the Runner's local control socket says, read without changing it. */
export type RunnerView = Readonly<{
  fence: "held" | "clear" | "unavailable";
  status: string;
  pid: number | null;
}>;

/** The installation's active release, as `status` shows it. */
export type InstalledVersion = ReleasePoint;

/** Files larger than this are rotated, keeping this many older copies. */
export const rotationLimits = { bytes: 10 * 1024 * 1024, keep: 3 } as const;
/** How often, in seconds, the rotation agent runs. */
export const rotationInterval = 3600;
export const rotationProgram = "log-rotation";
export const defaultLines = 100;
export const maximumLines = 100_000;

const names: Readonly<Record<string, string>> = {
  studio: "Studio",
  runner: "Runner",
  orchestrator: "Orchestrator",
  "studio-web": "Studio web app",
  dashboard: "Dashboard",
};

export const programName = (program: string): string =>
  names[program] ?? program;

export const rotationLabel = (id: string): string =>
  `quatilo-${id}-${rotationProgram}`;

/** The two files a launchd service writes in the data folder. */
export const logFiles = (data: string, program: string): readonly string[] => [
  `${data}/${program}.out.log`,
  `${data}/${program}.err.log`,
];

/** Every file the rotation agent rotates: each service's and its own. */
export const rotatedFiles = (
  data: string,
  programs: readonly string[],
): readonly string[] =>
  [...programs, rotationProgram].flatMap((program) => logFiles(data, program));

/** The command that shows a service's logs. */
export function logCommand(
  input: Readonly<{
    manager: "systemd" | "launchd";
    unit: string;
    files: readonly string[];
    lines: number;
    follow: boolean;
  }>,
): readonly string[] {
  return input.manager === "systemd"
    ? [
        "journalctl",
        "--user-unit",
        input.unit,
        "--lines",
        String(input.lines),
        "--no-pager",
        ...(input.follow ? ["--follow"] : []),
      ]
    : [
        "tail",
        "-n",
        String(input.lines),
        ...(input.follow ? ["-F"] : []),
        ...input.files,
      ];
}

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

const quote = (path: string) => `'${path.replaceAll("'", "'\\''")}'`;

export const line = (check: Check): string =>
  `${check.status.padEnd(7)}  ${check.subject}: ${check.detail}${check.fix ? `. Fix: ${check.fix}` : ""}`;

export const exitCode = (checks: readonly Check[]): 0 | 1 =>
  checks.some((check) => check.status === "problem") ? 1 : 0;

export function versionCheck(version: InstalledVersion | null): Check {
  return version
    ? ok(
        "Version",
        `${releaseLabel(version)} (commit ${version.commit}, built ${version.timestamp})`,
      )
    : problem(
        "Version",
        "the installed release cannot be read from current/.quatilo/release.json",
        "run quatilo upgrade to install a complete release",
      );
}

export function journalCheck(
  data: string,
  journal:
    | Readonly<{ kind: "missing" | "invalid" }>
    | Readonly<{ kind: "journal"; value: UpgradeJournal }>,
): Check | null {
  if (journal.kind === "missing") return null;
  if (journal.kind !== "journal")
    return problem(
      "Upgrade",
      "the upgrade journal cannot be read",
      `inspect ${quote(`${data}/upgrade-journal.json`)} before any other change`,
    );
  return ["healthy", "restored"].includes(journal.value.phase)
    ? null
    : problem(
        "Upgrade",
        `an upgrade stopped in its ${journal.value.phase} phase`,
        `run quatilo upgrade --data ${quote(data)} to finish or recover it`,
      );
}

function runnerDetail(
  runner: RunnerView,
  pid: number,
  unit: string,
): Check | string {
  const subject = `Runner (${unit})`;
  if (runner.fence === "unavailable" || runner.pid === null)
    return problem(
      subject,
      `running, pid ${pid}, but its control socket does not answer`,
      "read its logs with quatilo logs runner",
    );
  if (runner.pid !== pid)
    return problem(
      subject,
      `running, pid ${pid}, but its control socket belongs to pid ${runner.pid}`,
      "read its logs with quatilo logs runner",
    );
  if (runner.status === "drained")
    return problem(
      subject,
      `running, pid ${pid}, drained: it finished its runs and takes no new work`,
      "finish the upgrade or uninstall that drained it",
    );
  if (runner.status === "fenced")
    return problem(
      subject,
      `running, pid ${pid}, held for an upgrade`,
      "finish that upgrade",
    );
  if (runner.status === "active")
    return runner.fence === "clear"
      ? "active (busy or idle not reported)"
      : problem(
          subject,
          `running, pid ${pid}, draining or held for an upgrade or uninstall`,
          "finish that upgrade or uninstall",
        );
  return problem(
    subject,
    `running, pid ${pid}, but its control socket does not answer`,
    "read its logs with quatilo logs runner",
  );
}

export function unitCheck(
  program: string,
  unit: string,
  state: UnitState,
  runner?: RunnerView,
): Check {
  const subject = programName(program);
  const logs = `read its logs with quatilo logs ${program}`;
  if (state.kind === "running") {
    if (!runner) return ok(subject, `running, pid ${state.pid} (${unit})`);
    const detail = runnerDetail(runner, state.pid, unit);
    return typeof detail === "string"
      ? ok(subject, `running, pid ${state.pid}, ${detail} (${unit})`)
      : detail;
  }
  switch (state.kind) {
    case "missing":
      return problem(
        subject,
        `${unit} is not registered with the service manager`,
        "it was removed by quatilo uninstall or by hand; install again in a new folder",
      );
    case "unknown":
      return problem(
        subject,
        `the state of ${unit} cannot be read`,
        "check that the service manager answers for this user",
      );
    case "loaded":
      return problem(subject, `${unit} is loaded but not running`, logs);
    default:
      return problem(subject, `${unit} is ${state.kind}`, logs);
  }
}

export function healthCheck(
  address: string,
  expected: "ok" | "unauthorized",
  status: number | null,
): Check {
  const subject = `Health ${address}`;
  const fine =
    status !== null &&
    (expected === "unauthorized"
      ? status === 401
      : status >= 200 && status < 300);
  if (fine) return ok(subject, `answers ${status}`);
  return problem(
    subject,
    status === null ? "does not answer" : `answers ${status}`,
    "check the services above and their logs",
  );
}

export function containerCheck(
  name: string,
  port: number,
  state: ContainerState,
): Check {
  const subject = "PostgreSQL";
  switch (state) {
    case "running":
      return ok(subject, `container ${name} is running on 127.0.0.1:${port}`);
    case "unknown":
      return problem(
        subject,
        `the state of container ${name} cannot be read (configured port 127.0.0.1:${port})`,
        "start Docker",
      );
    case "missing":
      return problem(
        subject,
        `container ${name} does not exist (configured port 127.0.0.1:${port})`,
        "it was removed by quatilo uninstall or by hand",
      );
    default:
      return problem(
        subject,
        `container ${name} is ${state} (configured port 127.0.0.1:${port})`,
        `check docker logs ${name}`,
      );
  }
}

export function rotationCheck(
  rotation: Readonly<{ unit: ServiceUnit; state: UnitState }> | null,
  data: string,
): Check {
  const subject = "Log rotation";
  if (rotation === null)
    return warning(
      subject,
      "this installation has no rotation agent, so its log files grow until emptied",
      `empty large files in ${data} with : > <file>`,
    );
  const { unit, state } = rotation;
  if (state.kind === "loaded" || state.kind === "running")
    return ok(
      subject,
      `${unit.name} rotates the log files every ${rotationInterval / 60} minutes`,
    );
  return problem(
    subject,
    state.kind === "missing"
      ? `${unit.name} is not registered with launchd`
      : `${unit.name} is ${state.kind}`,
    "check the recorded launchd agent",
  );
}

/** What uninstall kept and how to remove the retained installation data. */
export function keptLines(
  input: Readonly<{
    id: string;
    volume: string;
    data: string;
    workspace: string;
    credentials: string;
  }>,
): readonly string[] {
  return [
    `Removed the services and the PostgreSQL container of installation ${input.id}. Kept:`,
    `- the database volume ${input.volume}; delete it with: docker volume rm ${input.volume}`,
    `- the data folder ${input.data}, with the state, versions, backups and logs; after backing it up, delete it with: rm -r -- ${quote(input.data)}`,
    `- the workspace ${input.workspace}`,
    `- the credentials ${input.credentials}`,
    "The workspace and credentials are separate; remove them yourself only if you no longer need them.",
  ];
}
