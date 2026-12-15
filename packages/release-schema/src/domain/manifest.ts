import { stableVersionPattern } from "./version";

export const releasePrograms = [
  "quatilo",
  "studio",
  "orchestrator",
  "runner",
  "studio-web",
  "dashboard",
  "db-prepare",
] as const;

export const schemaFiles = [
  "packages/fact-log/sql/schema.sql",
  "packages/work-queue/sql/schema.sql",
  "packages/content-store/sql/schema.sql",
  "apps/studio/sql/schema.sql",
  "apps/orchestrator/sql/schema.sql",
] as const;

export const maximumFileBytes = 512 * 1024 * 1024;
// shortcut: in-memory bundles are limited to 1 GiB, stream when bundles grow.
export const maximumBundleBytes = 1024 * 1024 * 1024;
export const maximumArchiveEntries = 1024;
export const maximumArchivePathBytes = 100;

export const releasePlatforms = [
  "darwin-arm64",
  "linux-x64",
  "linux-arm64",
] as const;
export type Platform = (typeof releasePlatforms)[number];

export function isReleasePlatform(value: unknown): value is Platform {
  return releasePlatforms.some((platform) => platform === value);
}

export type Manifest = Readonly<{
  /** The stable version `vX.Y.Z`; absent for a test build. */
  version?: string;
  commit: string;
  timestamp: string;
  platform: Platform;
  schema: string;
  files: Readonly<Record<string, string>>;
}>;

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const digest = (value: unknown): value is string =>
  typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);

export function readManifest(
  value: unknown,
):
  | Readonly<{ kind: "manifest"; value: Manifest }>
  | Readonly<{ kind: "invalid" }> {
  if (!object(value)) return { kind: "invalid" };
  const versioned = Object.hasOwn(value, "version");
  const fields = [
    ...(versioned ? ["version"] : []),
    "commit",
    "timestamp",
    "platform",
    "schema",
    "files",
  ];
  if (
    Object.keys(value).length !== fields.length ||
    (versioned &&
      (typeof value.version !== "string" ||
        !stableVersionPattern.test(value.version))) ||
    !fields.every((field) => Object.hasOwn(value, field)) ||
    typeof value.commit !== "string" ||
    !/^[0-9a-f]{40}$/.test(value.commit) ||
    typeof value.timestamp !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value.timestamp) ||
    !Number.isFinite(Date.parse(value.timestamp)) ||
    new Date(value.timestamp).toISOString() !==
      value.timestamp.replace("Z", ".000Z") ||
    !isReleasePlatform(value.platform) ||
    !digest(value.schema) ||
    !object(value.files)
  )
    return { kind: "invalid" };
  const names = [...releasePrograms, ...schemaFiles];
  const files = value.files;
  if (
    Object.keys(files).length > maximumArchiveEntries ||
    !names.every((name) => Object.hasOwn(files, name)) ||
    !Object.entries(files).every(
      ([name, hash]) =>
        name.length <= maximumArchivePathBytes &&
        /^(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/.test(name) &&
        name.split("/").every((part) => part !== "." && part !== "..") &&
        digest(hash),
    )
  )
    return { kind: "invalid" };
  return {
    kind: "manifest",
    value: {
      ...(versioned ? { version: value.version as string } : {}),
      commit: value.commit,
      timestamp: value.timestamp,
      platform: value.platform,
      schema: value.schema,
      files: { ...files } as Record<string, string>,
    },
  };
}
