// The Runner's ports, types only: records of functions passed as parameters.
// Each has a real adapter in `adapters/`, an in-memory fake in
// `testing/<port>.fake.ts` and a contract suite in `testing/<port>.contract.ts`
// that both pass (docs/architecture/code.md, docs/architecture/runner.md).
import type { Cancellation } from "./domain/cancellation.ts";
import type {
  CommitResult,
  PrepareMode,
  PrepareResult,
  PullRequestResult,
  PushResult,
  Target,
} from "./domain/code.ts";
import type { ContainerSpec } from "./domain/container-spec.ts";
import type { RunEvent } from "./domain/events.ts";
import type { PendingRequest, Snapshot } from "./domain/finished.ts";
import type { RunLayout } from "./domain/layout.ts";
import type {
  Connection,
  ContainerOptions,
  ContainerState,
  ContentRead,
  ContentWrite,
  FolderCreate,
  Instant,
  Place,
  Renewal,
  ResultWrite,
  SendResult,
  SessionRecord,
  StartResult,
  WorkClaim,
} from "./domain/observed.ts";
import type { OutputEntry } from "./domain/output.ts";
import type { ModelRef } from "./domain/provider.ts";
import type { RunResult } from "./domain/result.ts";

export type LocalControl = Readonly<{
  listen: (
    path: string,
    stop: (mode: "drain" | "force" | "hold") => void,
    status?: () => "active" | "drained" | "fenced",
  ) => Promise<"listening" | "unavailable">;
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
  close: () => Promise<void>;
}>;

/** Gives the next step request, keeps its lease, and takes its result. */
export type WorkSource = Readonly<{
  /** Waits for the next step and claims it; `cancelled` when the cancel arrives first. */
  next: (cancel: AbortSignal) => Promise<WorkClaim | "cancelled">;
  /** Keeps the claim's lease; a local step file has none and always renews. */
  renew: (claim: WorkClaim) => Promise<Renewal>;
  /** Records the claim's result once, only while its attempt holds the item. */
  finish: (claim: WorkClaim, result: RunResult) => Promise<ResultWrite>;
}>;

/** Content by hash, stored once. */
export type ContentStore = Readonly<{
  /** The content under this hash, checked against it. */
  read: (hash: string) => Promise<ContentRead>;
  /** Stores the content under its hash; never leaves partial content under a name. */
  write: (bytes: Uint8Array) => Promise<ContentWrite>;
}>;

/** Places under the limit, and the run folders. */
export type RunFolders = Readonly<{
  /**
   * Waits for a free place under the limit; a cancel ends the wait. Only a
   * place another run holds is waited for: `failed` when the places cannot
   * be written or locked for any other reason.
   */
  takePlace: (
    cancellation: Cancellation,
  ) => Promise<Place | "cancelled" | "failed">;
  release: (place: Place) => Promise<void>;
  exists: (name: string) => Promise<boolean>;
  /** The run folder's path, created or not. */
  path: (name: string) => string;
  /**
   * Creates the run folder exclusively with the layout, reading each input
   * file through `content`; never touches a folder it did not create.
   */
  create: (
    name: string,
    layout: RunLayout,
    content: (hash: string) => Promise<ContentRead>,
  ) => Promise<FolderCreate>;
  /** Copies the session workspace without environment files into an owned run folder. */
  copyWorkspace: (
    name: string,
    workspace: string,
    credentials: string,
  ) => Promise<"copied" | "failed">;
  /** `output/`, `output/files/` and everything under `output/files/`, never following a link. */
  listOutput: (name: string) => Promise<readonly OutputEntry[] | "failed">;
  /** A file of the output, by its path in the run folder, opened without following links. */
  readOutput: (name: string, path: string) => Promise<Uint8Array | "failed">;
  /** Writes a file under a run folder this process created, replacing none. */
  writeText: (
    name: string,
    path: string,
    text: string,
  ) => Promise<"written" | "failed">;
  /** Deletes a run folder this process created, and nothing else. */
  remove: (name: string) => Promise<"removed" | "not-created" | "failed">;
  /**
   * Run folders an earlier process of this owner's name and command left:
   * each marked with them, and not created by this process (spec 006, FR-010).
   */
  leftovers: () => Promise<readonly string[] | "failed">;
  /** Deletes one leftover; `refused` for any folder `leftovers` would not list. */
  removeLeftover: (name: string) => Promise<"removed" | "refused" | "failed">;
}>;

/** One Runner name per machine (spec 006, FR-004). */
export type NameLocks = Readonly<{
  /**
   * Holds the name's lock for the rest of the process's life: `taken` while
   * another process holds it, `failed` when the lock cannot be used. The
   * operating system frees it when the process ends, however it ends.
   */
  hold: (name: string) => Promise<"held" | "taken" | "failed">;
}>;

/** Records what happens during a run. */
export type RunEvents = Readonly<{
  emit: (event: RunEvent) => Promise<void>;
}>;

/** Time, for durations, polling and the timeout. */
export type Clock = Readonly<{
  now: () => Instant;
  /** Resolves after `ms`, or as soon as `cancel` aborts. Never rejects. */
  sleep: (ms: number, cancel: AbortSignal) => Promise<void>;
}>;

/** New identifiers, such as event ids. */
export type Ids = Readonly<{
  /** A new random UUID. */
  next: () => string;
}>;

export type Containers = Readonly<{
  /** Whether the image is on the machine; never pulls it. */
  imageExists: (image: string) => Promise<"present" | "missing" | "unknown">;
  /** Starts the hardened container with pulling turned off. */
  start: (spec: ContainerSpec) => Promise<StartResult>;
  state: (name: string) => Promise<ContainerState>;
  options: (name: string) => Promise<ContainerOptions | "unknown">;
  /** Stops and removes the container; `failed` when Docker refused or did not answer. */
  remove: (name: string) => Promise<"removed" | "failed">;
  /** Names of every container, running or not, with exactly this name. */
  list: (name: string) => Promise<readonly string[] | "failed">;
  /** Names of every container, running or not, carrying all these labels. */
  listLabelled: (
    labels: Readonly<Record<string, string>>,
  ) => Promise<readonly string[] | "failed">;
}>;

export type AgentSession = Readonly<{
  /** Whether OpenCode's server answers and has loaded the workspace's configuration. */
  ready: (connection: Connection) => Promise<boolean>;
  connectExternal: (
    connection: Connection,
    provider: string,
    timeoutMs: number,
    signal: AbortSignal,
  ) => Promise<"connected" | "pending" | "unknown" | "failed">;
  externalModel: (
    connection: Connection,
    model: string,
    timeoutMs: number,
    signal: AbortSignal,
  ) => Promise<"ready" | "pending" | "failed">;
  /** Creates the main session with this id, model and thinking; creating it again returns it unchanged. */
  create: (
    connection: Connection,
    input: Readonly<{ sessionId: string; model: string; thinking?: string }>,
  ) => Promise<"created" | "failed">;
  /**
   * Sends the instructions with the skill. The message id makes a second send
   * with the same id return the first message instead of adding one.
   */
  send: (
    connection: Connection,
    input: Readonly<{
      sessionId: string;
      messageId: string;
      instructions: string;
      skill: string;
    }>,
  ) => Promise<SendResult>;
  /** Whether the message with this id reached the session. */
  arrival: (
    connection: Connection,
    sessionId: string,
    messageId: string,
  ) => Promise<"arrived" | "not-arrived" | "unknown">;
  /**
   * Every session's state, what is still running or undelivered, pending
   * requests, whether the main session failed and its last failed model
   * call. With `since`, the id of a message of the main session, only what
   * the main session recorded after it counts for its state, its failure and
   * its last failed call.
   */
  snapshot: (
    connection: Connection,
    mainId: string,
    since: string | null,
  ) => Promise<Snapshot>;
  /** Stops the session's current work, such as a model call waiting for a retry. */
  interrupt: (
    connection: Connection,
    sessionId: string,
  ) => Promise<"interrupted" | "failed">;
  /** Makes the session use this model and thinking from its next model call on. */
  switchModel: (
    connection: Connection,
    sessionId: string,
    model: ModelRef,
  ) => Promise<"switched" | "failed">;
  /**
   * Sends a message the model reads as input and that starts the session
   * again. The message id makes a second send return the first.
   */
  resume: (
    connection: Connection,
    input: Readonly<{ sessionId: string; messageId: string; text: string }>,
  ) => Promise<SendResult>;
  /** Refuses a permission request or a question, never granting anything. */
  refuse: (
    connection: Connection,
    pending: PendingRequest,
  ) => Promise<"refused" | "failed">;
  /** Stops the main session and every session descending from it. */
  stopAll: (
    connection: Connection,
    mainId: string,
  ) => Promise<"stopped" | "failed">;
  /** Ids of the main session and every session descending from it. */
  runSessions: (
    connection: Connection,
    mainId: string,
  ) => Promise<readonly string[] | "unknown">;
  /** A session's messages, agent, model and token usage. */
  read: (
    connection: Connection,
    sessionId: string,
  ) => Promise<SessionRecord | "unreadable">;
}>;

/**
 * The repositories of a code run (spec 015, research R3 to R10): each
 * prepared in the run folder, its working tree at `repos/<service>` and its
 * Git data at `git/<service>`, never mounted. The adapter holds the Runner's
 * author and reads the token itself; no token passes through the port.
 */
export type Repositories = Readonly<{
  /** Prepares the repository on the branch, recording the remote heads it saw. */
  prepare: (
    input: Readonly<{
      /** The run folder's absolute path. */
      folder: string;
      target: Target;
      branch: string;
      prepare: PrepareMode;
      signal: AbortSignal;
    }>,
  ) => Promise<PrepareResult>;
  /** Commits what the session changed, at most once, or reports it unchanged. */
  commit: (
    input: Readonly<{
      folder: string;
      service: string;
      message: string;
      sign?: Readonly<{ repository: string; expected: string | null }>;
      signal: AbortSignal;
    }>,
  ) => Promise<CommitResult>;
  /** Pushes the commit to the branch only, accepted only on the expected remote head. */
  push: (
    input: Readonly<{
      folder: string;
      service: string;
      repository: string;
      branch: string;
      commit: string;
      /** The remote head prepared for this attempt; null for a branch that did not exist. */
      expected: string | null;
      signed?: true;
      signal: AbortSignal;
    }>,
  ) => Promise<PushResult>;
}>;

/** Where pull requests are found and opened (spec 015, FR-016). */
export type CodeHost = Readonly<{
  /**
   * The open pull request from the branch to the base, found or opened. One
   * it opens gets the title and body; one it finds gets them only with
   * `update` (spec 110). An update the host refuses still answers `found`,
   * with the pull request's text as it was.
   */
  ensurePullRequest: (
    input: Readonly<{
      repository: string;
      branch: string;
      base: string;
      title: string;
      body: string;
      update?: boolean;
    }>,
  ) => Promise<PullRequestResult>;
}>;
