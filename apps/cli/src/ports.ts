// The CLI's ports, types only (docs/architecture/code.md).
import type { Child } from "./domain/child.ts";
import type { Entry } from "./domain/doctor.ts";
import type {
  ContainerState,
  Rotation,
  ServiceUnit,
  UnitState,
} from "./domain/lifecycle.ts";
import type { InstalledVersion, UpgradeJournal } from "./domain/release.ts";
import type {
  FoundRelease,
  ReleaseRequest,
  StageInput,
  StageResult,
} from "./domain/stage.ts";
import type { State } from "./domain/state.ts";

export type Docker = Readonly<{
  /** Whether the Docker daemon answers. */
  answers: () => Promise<boolean>;
  /** Whether the `docker` command exists and its daemon answers, with the server's version. */
  version: () => Promise<
    | Readonly<{ kind: "missing" | "silent" }>
    | Readonly<{ kind: "answers"; server: string }>
  >;
  /** Downloads an image; whether it succeeded. */
  pull: (image: string) => Promise<boolean>;
  imagePresent: (image: string) => Promise<boolean>;
  containerExists: (name: string) => Promise<boolean>;
  containerState: (name: string) => Promise<ContainerState>;
  /**
   * Starts PostgreSQL in a container on 127.0.0.1, its data in a volume of the
   * same name. The superuser's password stays in `passwordFile`, an absolute
   * host path mounted read only; no argument carries it.
   */
  startPostgres: (
    input: Readonly<{
      name: string;
      image: string;
      port: number;
      passwordFile: string;
      persistent?: boolean;
    }>,
  ) => Promise<boolean>;
  /**
   * The image ID of an existing container and the host file it reads its
   * password from: a read-only bind mount named by `POSTGRES_PASSWORD_FILE`,
   * or null when the container takes the password some other way. Null for
   * a missing container or one Docker cannot describe.
   */
  postgresSetup: (
    name: string,
  ) => Promise<Readonly<{ image: string; passwordFile: string | null }> | null>;
  /** Stops a container and keeps it; whether it is stopped. */
  stop: (name: string) => Promise<boolean>;
  /** Starts an existing container; whether Docker started it. */
  start: (name: string) => Promise<boolean>;
  /** Renames a container; whether Docker renamed it. */
  rename: (from: string, to: string) => Promise<boolean>;
  /** Waits until PostgreSQL in the container takes connections, up to `ms`. */
  waitReady: (name: string, ms: number) => Promise<boolean>;
  /** Stops and removes the container, keeping its volume. */
  remove: (name: string) => Promise<void>;
}>;

export type ServiceManager = Readonly<{
  state: (unit: ServiceUnit) => Promise<UnitState>;
  remove: (
    unit: ServiceUnit,
    digest: string | undefined,
    mustBeStopped?: boolean,
  ) => Promise<boolean>;
}>;

export type LogFiles = Readonly<{
  rotate: (path: string, limit: number, keep: number) => Promise<Rotation>;
}>;

export type HttpProbe = Readonly<{
  status: (address: string) => Promise<number | null>;
}>;

export type Processes = Readonly<{
  /** Starts a long-running process, its output passed through. */
  start: (
    command: readonly string[],
    env: Readonly<Record<string, string>>,
  ) => Child;
  /** Runs a process to its end; `stdin` is passed through when "inherit", or is the given text. */
  run: (
    command: readonly string[],
    env: Readonly<Record<string, string>>,
    stdin: "inherit" | "none" | Readonly<{ text: string }>,
  ) => Promise<number>;
  /** Whether `port` can be bound on `host`, 127.0.0.1 by default. */
  portFree: (port: number, host?: string) => Promise<boolean>;
  /** Runs a process to its end with no input; its code and standard error, at most 64 KiB. */
  capture: (
    command: readonly string[],
    env: Readonly<Record<string, string>>,
  ) => Promise<Readonly<{ code: number; error: string }>>;
}>;

export type Files = Readonly<{
  kind: (
    path: string,
    followLinks?: boolean,
  ) => Promise<"folder" | "file" | null>;
  /** Creates a folder and its parents, only the owner may read it. */
  makeFolder: (path: string) => Promise<void>;
  /** Makes an existing folder readable only by its owner. */
  makePrivate: (folder: string) => Promise<void>;
  /** Writes a new file only its owner may read, with its folders; never replaces one. */
  createFile: (path: string, content: string) => Promise<"created" | "exists">;
  /** Whether a folder is the same as or lies within another, after resolving links. */
  inside: (folder: string, parent: string) => Promise<boolean>;
  /** The data folder's state; null when there is none or it cannot be read. */
  readState: (folder: string) => Promise<State | null>;
  /** Writes the state, readable only by its owner. */
  writeState: (folder: string, state: State) => Promise<void>;
  readJournal: (
    folder: string,
  ) => Promise<
    | Readonly<{ kind: "missing" | "invalid" }>
    | Readonly<{ kind: "journal"; value: UpgradeJournal }>
  >;
  writeJournal: (folder: string, journal: UpgradeJournal) => Promise<void>;
  clearJournal: (folder: string, journal: UpgradeJournal) => Promise<boolean>;
  lockUpgrade: (
    folder: string,
  ) => Promise<
    | Readonly<{ kind: "busy" | "unavailable" }>
    | Readonly<{ kind: "locked"; release: () => Promise<void> }>
  >;
  writeJson: (path: string, content: unknown) => Promise<void>;
  readText: (path: string) => Promise<string | null>;
  readYaml: (path: string) => Promise<unknown>;
  writeSecret: (path: string, content: string) => Promise<void>;
  /** Every entry inside a folder at any depth, links not followed; null when it is not a readable folder. */
  entries: (folder: string) => Promise<readonly Entry[] | null>;
}>;

export type Machine = Readonly<{
  /** Bytes this user may still write on the disk of `path`, or of its nearest existing parent. */
  freeBytes: (path: string) => Promise<number | null>;
  /** Whether systemd keeps the user's manager running without a login; null when this is not known. */
  linger: (user: string) => Promise<boolean | null>;
  /** What starts Docker when the user logs in on macOS. */
  dockerAtLogin: () => Promise<readonly ("docker-desktop" | "colima")[]>;
}>;

export type Randomness = Readonly<{
  /** 12 hexadecimal characters. */
  id: () => string;
  /** 32 hexadecimal characters. */
  secret: () => string;
}>;

export type ReleaseVerifier = Readonly<{
  verify: (
    input: Readonly<{
      artifact: Uint8Array;
      evidence: Uint8Array;
      repository: string;
      commit: string;
      /** The Git ref the release workflow ran on: `refs/heads/main` or `refs/tags/<version>`. */
      ref: string;
    }>,
  ) => Promise<"verified" | "refused">;
}>;

export type RunnerControl = Readonly<{
  request: (
    path: string,
    action: "probe" | "drain" | "force" | "hold" | "status",
  ) => Promise<
    | "ready"
    | "draining"
    | "cancelling"
    | "active"
    | "drained"
    | "fenced"
    | "unavailable"
  >;
  pid: (path: string) => Promise<number | null>;
  fence: (
    path: string,
    request:
      | Readonly<{ action: "read" }>
      | Readonly<{ action: "acquire" | "check" | "release"; token: string }>,
  ) => Promise<"held" | "clear" | "unavailable">;
}>;

export type ReleaseStager = Readonly<{
  stage: (input: StageInput) => Promise<StageResult>;
}>;

export type ReleaseSource = Readonly<{
  /** The newest release the request selects, or the exact tag it names. */
  latest: (
    request: ReleaseRequest,
  ) => Promise<FoundRelease | Readonly<{ kind: "refused"; reason: string }>>;
}>;

export type Installation = Readonly<{
  current: () => Promise<InstalledVersion | null>;
  validate: (candidate: string) => Promise<readonly string[]>;
  stopRunner: (
    input: Readonly<{
      force: boolean;
      rollback: boolean;
      fenceToken: string;
    }>,
  ) => Promise<"stopped" | "unsupported" | "timeout" | "failed">;
  stopServices: () => Promise<boolean>;
  migrate: (
    candidate: string,
  ) => Promise<"ready" | "backup-failed" | "migration-failed">;
  databaseMatches: (version: string) => Promise<boolean>;
  select: (path: string) => Promise<boolean>;
  start: () => Promise<boolean>;
  healthy: () => Promise<boolean>;
}>;
