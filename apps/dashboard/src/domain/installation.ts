// An installation's data folder as the Installation view shows it: the
// installed version and the versions staged beside it, the services and their
// health, the upgrade in its journal and the forced ones kept in its history,
// the database backups upgrades left, and the capability plugins its
// workspace declares (docs/architecture/distribution.md). The adapter reads
// the files; this module only decides. It never reads `state.json`, which
// holds the database passwords, nor the dashboard's own password file.
import { mask } from "./mask.ts";

export type VersionFolder = Readonly<{
  /** `<commit>-<sha256 of release.json>`, as the installation names it. */
  name: string;
  /** The text of the folder's `.quatilo/release.json`, or null when unreadable. */
  release: string | null;
}>;

export type JournalFile = Readonly<{ text: string; changedAt: string }>;

export type BackupFile = Readonly<{
  name: string;
  bytes: number;
  createdAt: string;
}>;

/** What the adapter gathered from a data folder, unparsed but for YAML and package files. */
export type FolderFiles = Readonly<{
  folder: string;
  installation: string | null;
  /** The version folder `current` points to, or null when it points nowhere inside `versions`. */
  current: string | null;
  versions: readonly VersionFolder[];
  journal: JournalFile | null;
  history: readonly JournalFile[];
  backups: readonly BackupFile[];
  /** The workspace's `plugins/plugins.yaml`, parsed, or null when it has none. */
  plugins: unknown;
  pluginsProblem: string | null;
  /** Each declared plugin package's `package.json` in the workspace, parsed, by package name. */
  packages: Readonly<Record<string, unknown>>;
}>;

export type Settings = Readonly<{
  repository: string | null;
  manager: string | null;
  workspace: string | null;
  services: readonly Readonly<{ program: string; unit: string }>[];
  studioUrl: string | null;
  healthUrls: readonly string[];
}>;

export type VersionInfo = Readonly<{
  name: string;
  commit: string | null;
  timestamp: string | null;
  current: boolean;
}>;

export type Journal = Readonly<{
  phase: string;
  previous: string | null;
  candidate: string | null;
  forceUpgrade: boolean;
  forceRollback: boolean;
  changedAt: string;
}>;

export type PluginInfo = Readonly<{
  capability: string;
  package: string;
  version: number | null;
  variables: readonly string[];
  timeoutMs: number | null;
  /** The installed package's version, or null when it is not in the workspace's `node_modules`. */
  installed: string | null;
  /** Why the plugin cannot load as declared, or null when nothing here says so. */
  problem: string | null;
}>;

export type HealthTarget = Readonly<{
  address: string;
  /** What a healthy service answers: any 2xx, or 401 for Studio's catalog without a session. */
  expect: "2xx" | "401";
}>;

export type HealthCheck = HealthTarget &
  Readonly<{ status: number | null; ok: boolean; error: string | null }>;

export type InstallationInfo = Readonly<{
  folder: string;
  settings: Settings | null;
  settingsProblem: string | null;
  versions: readonly VersionInfo[];
  journal: Journal | null;
  history: readonly Journal[];
  backups: readonly BackupFile[];
  plugins: readonly PluginInfo[];
  pluginsProblem: string | null;
}>;

export type InstallationRead = InstallationInfo &
  Readonly<{ health: readonly HealthCheck[] }>;

const record = (value: unknown): Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;
const number = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const json = (raw: string | null): unknown => {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const loopbackHosts = ["127.0.0.1", "localhost", "[::1]"];

/** Whether an address is plain HTTP on this machine, the only kind the view probes. */
export function isLoopbackHttp(address: string): boolean {
  try {
    const url = new URL(address);
    return url.protocol === "http:" && loopbackHosts.includes(url.hostname);
  } catch {
    return false;
  }
}

export function settingsOf(raw: string | null): Settings | null {
  const value = record(json(raw));
  if (value.version !== 1) return null;
  const services = Array.isArray(value.services) ? value.services : [];
  return {
    repository: text(value.repository),
    manager: text(value.manager),
    workspace: text(value.workspace),
    services: services.map((entry) => ({
      program: text(record(entry).program) ?? "service",
      unit: text(record(entry).unit) ?? "",
    })),
    studioUrl: text(value.studioUrl),
    healthUrls: (Array.isArray(value.healthUrls) ? value.healthUrls : [])
      .map(text)
      .filter((url): url is string => url !== null),
  };
}

const commitOf = (identity: unknown) => {
  const commit = text(record(identity).commit);
  if (commit !== null) return commit;
  const path = text(record(identity).path);
  return path?.split("/").at(-1)?.split("-")[0] ?? null;
};

export function journalOf(file: JournalFile): Journal | null {
  const value = record(json(file.text));
  const phase = text(value.phase);
  if (phase === null) return null;
  return {
    phase,
    previous: commitOf(value.previous),
    candidate: commitOf(value.candidate),
    forceUpgrade: value.forceUpgrade === true,
    forceRollback: value.forceRollback === true,
    changedAt: file.changedAt,
  };
}

/** Where the view probes health: the installation's health URLs and Studio's catalog, loopback only. */
export function healthTargetsOf(
  settings: Settings | null,
): readonly HealthTarget[] {
  if (settings === null) return [];
  const targets: HealthTarget[] = settings.healthUrls.map((address) => ({
    address,
    expect: "2xx",
  }));
  const studio = settings.services.some((s) => s.program === "studio");
  return [
    ...targets,
    ...(studio && settings.studioUrl !== null
      ? [
          {
            address: `${settings.studioUrl.replace(/\/$/, "")}/catalog`,
            expect: "401" as const,
          },
        ]
      : []),
  ].filter((target) => isLoopbackHttp(target.address));
}

/**
 * Whether a declared package name is a plain npm name, `name` or
 * `@scope/name`, that cannot step outside `node_modules`: no `.` or `..`, no
 * segment starting with a dot, no other separator.
 */
export const isPackageName = (name: string): boolean =>
  /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name);

/** The plugins the workspace declares, with what the installed packages say about them. */
export function pluginsOf(
  registry: unknown,
  packages: Readonly<Record<string, unknown>>,
): readonly PluginInfo[] {
  const plugins = record(registry).plugins;
  return (Array.isArray(plugins) ? plugins : []).map((entry): PluginInfo => {
    const plugin = record(entry);
    const name = text(plugin.package) ?? "";
    const capability = text(plugin.capability) ?? "unknown";
    const version = number(plugin.version);
    const manifest = record(packages[name]);
    const declared = record(manifest.quatilo);
    const installed = text(manifest.version);
    const problem = !isPackageName(name)
      ? "not a package name"
      : Object.keys(manifest).length === 0
        ? "not installed in the workspace's node_modules"
        : text(declared.capability) !== capability
          ? `the package declares capability ${text(declared.capability) ?? "none"}`
          : number(declared.version) !== version
            ? `the package declares version ${number(declared.version) ?? "none"}`
            : null;
    return {
      capability,
      package: name,
      version,
      variables: (Array.isArray(plugin.variables) ? plugin.variables : [])
        .map(text)
        .filter((v): v is string => v !== null),
      timeoutMs: number(plugin.timeoutMs),
      installed,
      problem,
    };
  });
}

/** The installation as the view shows it, every text masked; health comes from the adapter's probes. */
export function installationOf(files: FolderFiles): InstallationInfo {
  const settings = settingsOf(files.installation);
  const versions = files.versions
    .map((folder): VersionInfo => {
      const release = record(json(folder.release));
      return {
        name: folder.name,
        commit: text(release.commit) ?? folder.name.split("-")[0] ?? null,
        timestamp: text(release.timestamp),
        current: folder.name === files.current,
      };
    })
    .toSorted(
      (a, b) =>
        (b.timestamp ?? "").localeCompare(a.timestamp ?? "") ||
        a.name.localeCompare(b.name),
    );
  return mask({
    folder: files.folder,
    settings,
    settingsProblem:
      files.installation === null
        ? "installation.json is missing or unreadable: this folder is not an installation"
        : settings === null
          ? "installation.json is not a version 1 installation"
          : null,
    versions,
    journal: files.journal === null ? null : journalOf(files.journal),
    history: files.history
      .map(journalOf)
      .filter((journal): journal is Journal => journal !== null)
      .toSorted((a, b) => b.changedAt.localeCompare(a.changedAt)),
    backups: files.backups.toSorted((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    ),
    plugins: pluginsOf(files.plugins, files.packages),
    pluginsProblem: files.pluginsProblem,
  }) as InstallationInfo;
}

/** A health answer against what the service should answer. */
export function healthCheckOf(
  target: HealthTarget,
  status: number | null,
  error: string | null,
): HealthCheck {
  const ok =
    status !== null &&
    (target.expect === "401" ? status === 401 : status >= 200 && status < 300);
  return { ...target, status, ok, error };
}

export type UpgradeEntry = Readonly<{
  time: string;
  kind: "version" | "journal" | "forced" | "backup";
  title: string;
  detail: string | null;
  tone: "ok" | "warn" | "bad" | "info";
}>;

const shortCommit = (commit: string | null) => commit?.slice(0, 7) ?? "?";
const phaseTone = (phase: string): UpgradeEntry["tone"] =>
  phase === "healthy"
    ? "ok"
    : phase === "restored"
      ? "warn"
      : phase === "recovery-failed" || phase === "migrating"
        ? "bad"
        : "info";

/**
 * What the folder tells of the installation's history, newest first: each
 * staged version by its release time, the upgrade in the journal and the
 * forced ones in its history by when their file last changed, and each
 * backup an upgrade took before migrating. The journal keeps no times of its
 * own and a successful upgrade is forgotten by the next one, so this is all
 * the folder knows.
 */
export function upgradeHistoryOf(
  info: InstallationInfo,
): readonly UpgradeEntry[] {
  const journal = (
    entry: Journal,
    kind: "journal" | "forced",
  ): UpgradeEntry => ({
    time: entry.changedAt,
    kind,
    title: `Upgrade ${shortCommit(entry.previous)} → ${shortCommit(entry.candidate)}: ${entry.phase}`,
    detail:
      [
        entry.forceUpgrade ? "forced upgrade" : "",
        entry.forceRollback ? "forced rollback" : "",
      ]
        .filter(Boolean)
        .join(", ") || null,
    tone: phaseTone(entry.phase),
  });
  return [
    ...info.versions.flatMap((version): UpgradeEntry[] =>
      version.timestamp === null
        ? []
        : [
            {
              time: version.timestamp,
              kind: "version",
              title: `Version ${shortCommit(version.commit)} released`,
              detail: version.current ? "installed now" : "staged in versions/",
              tone: version.current ? "ok" : "info",
            },
          ],
    ),
    ...(info.journal ? [journal(info.journal, "journal")] : []),
    ...info.history.map((entry) => journal(entry, "forced")),
    ...info.backups.map(
      (backup): UpgradeEntry => ({
        time: backup.createdAt,
        kind: "backup",
        title: "Database backup before migrating",
        detail: `${backup.name}, ${backup.bytes} bytes`,
        tone: "info",
      }),
    ),
  ].toSorted((a, b) => b.time.localeCompare(a.time));
}
