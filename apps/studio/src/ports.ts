// Studio's ports, types only (docs/architecture/studio.md, "Ports"): each a
// record of functions with a real adapter, an in-memory fake and one
// contract suite. `Tx` is the store's transaction, which WorkRequests and
// Facts share so a decision is stored, enqueued and recorded at once.

import type { ArtifactEvent } from "./domain/artifact-events.ts";
import type { Problems } from "./domain/catalog.ts";
import type { ContentRead } from "./domain/content.ts";
import type { FlowFile, WorkspaceFile, WorkspaceText } from "./domain/flow.ts";
import type { ListBatch, ListCandidate } from "./domain/list.ts";
import type { LibraryAction, LibraryOperation } from "./domain/library.ts";
import type { Artifact, Change } from "./domain/run.ts";
import type { ExecutionHold } from "./domain/reopen.ts";
import type { TeamFile } from "./domain/workspace.ts";

export type StudioStore<Tx> = Readonly<{
  /**
   * Runs `work` in one transaction and returns its `result`: commits when it
   * answers `commit: true`, rolls back when it answers `commit: false` or
   * throws, which it rethrows.
   */
  transaction: <T>(
    work: (tx: Tx) => Promise<Readonly<{ commit: boolean; result: T }>>,
  ) => Promise<T>;
  /** Reads an artifact with every flow run as one state, holding off writers until the transaction ends, and locking its row for a write when `lock`; null when there is none. */
  loadArtifact: (tx: Tx, id: string, lock: boolean) => Promise<Artifact | null>;
  hasOngoingWork: (tx: Tx, artifact: string) => Promise<boolean>;
  /** What the artifact's facts, and those the Orchestrator has not read yet, say of its executions (specs/110-reopen-step). */
  executionHold: (tx: Tx, artifact: string) => Promise<ExecutionHold>;
  storeContent: (tx: Tx, bytes: Uint8Array) => Promise<string>;
  libraryActions: (
    tx: Tx,
    artifact: string,
  ) => Promise<readonly LibraryAction[]>;
  addLibraryAction: (tx: Tx, action: LibraryAction) => Promise<void>;
  libraryOperation: (
    tx: Tx,
    artifact: string,
    person: string,
    id: string,
  ) => Promise<LibraryOperation | null>;
  addLibraryOperation: (tx: Tx, operation: LibraryOperation) => Promise<void>;
  /** The active artifacts with their flow runs, or only the archived ones when `archived`, the newest first. */
  listArtifacts: (tx: Tx, archived: boolean) => Promise<readonly Artifact[]>;
  listCandidates: (
    tx: Tx,
    query: ListBatch,
  ) => Promise<readonly ListCandidate[]>;
  /** The artifact a flow run belongs to, or null. */
  artifactOfFlowRun: (tx: Tx, flowRun: string) => Promise<string | null>;
  /** The artifact whose round enqueued a work item, or null. */
  artifactOfWorkItem: (tx: Tx, workItem: string) => Promise<string | null>;
  /** Stores a decision's changes in order, and moves the artifact's revision once. */
  apply: (
    tx: Tx,
    artifact: string,
    changes: readonly Change[],
  ) => Promise<void>;
  /** How many times the artifact changed, or null when it does not exist. */
  revision: (artifact: string) => Promise<number | null>;
  collectionRevision: () => Promise<number>;
  /** Keeps a session token, which the store never holds in clear. */
  createSession: (
    token: string,
    username: string,
    expiresAt: string,
  ) => Promise<void>;
  /** The username a token signs in, while it has not expired at `now`; null otherwise. */
  personOfToken: (token: string, now: string) => Promise<string | null>;
  endSession: (token: string, now: string) => Promise<void>;
  /** Ends every token of the person that has not expired at `now`, so none signs them in after `now`. */
  endSessions: (username: string, now: string) => Promise<void>;
}>;

export type WorkRequests<Tx> = Readonly<{
  /** Enqueues one `session.run` event in the transaction, with its round's attempt limit. */
  enqueue: (
    tx: Tx,
    event: Readonly<Record<string, unknown>>,
    attemptLimit: number,
  ) => Promise<void>;
}>;

export type Facts<Tx> = Readonly<{
  ofArtifact: (
    tx: Tx,
    artifact: string,
  ) => Promise<readonly Readonly<Record<string, unknown>>[]>;
  /** Writes Studio's facts in the transaction; a fact the contract refuses is a defect. */
  write: (
    tx: Tx,
    events: readonly Readonly<Record<string, unknown>>[],
  ) => Promise<void>;
  /** The facts of a flow run, in order, as type and actor. */
  ofFlowRun: (
    tx: Tx,
    flowRun: string,
  ) => Promise<
    readonly Readonly<{ type: string; actorKind: string; actorId: string }>[]
  >;
}>;

export type ArtifactEvents<Tx> = Readonly<{
  save: (tx: Tx, event: ArtifactEvent) => Promise<void>;
  executionForWork: (
    tx: Tx,
    artifact: string,
    workItem: string,
    before: string,
  ) => Promise<string | null>;
  after: (
    artifact: string,
    position: string,
  ) => Promise<readonly ArtifactEvent[]>;
}>;

/** Content by hash, read-only: the Runner writes it. */
export type ContentStore = Readonly<{
  hash: (bytes: Uint8Array) => string;
  read: (hash: string) => Promise<ContentRead>;
  /** The hashes of the list that are not stored. */
  missing: (hashes: readonly string[]) => Promise<readonly string[]>;
}>;

/** The workspace folder, read each time Studio uses it, never written. */
export type Workspace = Readonly<{
  catalog: () => Promise<WorkspaceFile>;
  options: () => Promise<WorkspaceFile>;
  /** `models.yaml`, parsed as YAML. */
  models: () => Promise<WorkspaceFile>;
  /** `opencode.json`, parsed as JSON. */
  opencode: () => Promise<WorkspaceFile>;
  flows: () => Promise<readonly FlowFile[]>;
  teams: () => Promise<readonly TeamFile[]>;
  /** The files of `executions/`, parsed as YAML, sorted by file; Studio reads only the roles each names under `restart`. */
  executions: () => Promise<readonly FlowFile[]>;
  /** A text file of the workspace, such as the round text `studio.yaml` names, by its relative path. */
  text: (path: string) => Promise<WorkspaceText>;
}>;

/** Proves who a person is (docs/architecture/studio.md, "Extension"). */
export type Authentication = Readonly<{
  /** Whether the password is the person's; false for an unknown username. */
  verify: (username: string, password: string) => Promise<boolean>;
  addAccount: (
    username: string,
    password: string,
    createdAt: string,
  ) => Promise<"created" | "exists">;
  /** Creates the account only when there is no account at all, decided atomically. */
  addFirstAccount: (
    username: string,
    password: string,
    createdAt: string,
  ) => Promise<"created" | "accounts-exist">;
  /** Replaces the password of an existing account; "unknown" when there is none. */
  setPassword: (
    username: string,
    password: string,
  ) => Promise<"changed" | "unknown">;
}>;

/** Says which roles a person holds. */
export type Roles = Readonly<{
  /** The person's roles; null when the person is not a member; the problems when roles cannot be read. */
  rolesOf: (username: string) => Promise<readonly string[] | null | Problems>;
}>;

export type Clock = Readonly<{ now: () => string }>;

export type Ids = Readonly<{
  /** A new UUID. */
  next: () => string;
  /** A new session token: 64 hexadecimal characters of randomness. */
  token: () => string;
}>;
