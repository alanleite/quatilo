// The Orchestrator's ports, types only (docs/architecture/orchestrator.md,
// "Ports"; specs/016-orchestrator/plan.md): each a record of functions with a
// real adapter, an in-memory fake and one contract suite. `Tx` is the
// store's transaction, which WorkRequests and Facts share, so a decision is
// stored, enqueued and recorded at once.
import type { ArtifactFact } from "./domain/approval.ts";
import type {
  PluginInvocation,
  PluginResult,
} from "./domain/capability-plugins.ts";
import type { ExperimentRequest } from "./domain/experiment-simulation.ts";
import type { Event, FactReadRefused } from "./domain/facts.ts";
import type {
  MergeAnswer,
  PullRequest,
  Seen,
  Unreachable,
  UpdateAnswer,
} from "./domain/merge.ts";
import type { FollowedKey, FollowedPull, PullState } from "./domain/follow.ts";
import type { ExecutionRun, MergePolicy } from "./domain/run.ts";
import type { ManagedLaunch } from "./domain/managed-launch.ts";
import type { CloseAnswer, DeleteAnswer } from "./domain/pull-request.ts";
import type { WorkspaceFile } from "./domain/workspace.ts";

export type ExperimentSimulator = Readonly<{
  invoke: (request: ExperimentRequest, now: string) => Promise<unknown>;
}>;

export type OrchestratorStore<Tx> = Readonly<{
  /**
   * Runs `work` in one transaction and returns its `result`: commits when it
   * answers `commit: true`, rolls back when it answers `commit: false` or
   * throws, which it rethrows.
   */
  transaction: <T>(
    work: (tx: Tx) => Promise<Readonly<{ commit: boolean; result: T }>>,
  ) => Promise<T>;
  /** An execution run, its row locked until the transaction ends when `lock`; null when there is none. */
  loadRun: (tx: Tx, id: string, lock: boolean) => Promise<ExecutionRun | null>;
  isArtifactArchived: (tx: Tx, artifact: string) => Promise<boolean>;
  /** The run a work item belongs to, or null. */
  runOfWorkItem: (tx: Tx, workItem: string) => Promise<string | null>;
  /** The run going or stopped for a person on the artifact, or null. */
  holdingRun: (tx: Tx, artifact: string) => Promise<string | null>;
  /** The runs going in their merge step, the oldest first. */
  runsInMerge: () => Promise<readonly string[]>;
  /** Follows the pull request, or moves it to the run that reported it again. */
  followPullRequest: (tx: Tx, pull: FollowedPull) => Promise<void>;
  /**
   * Stops following the pull request, only when it was last reported before
   * the fact at `before` when one is given; one not followed changes nothing.
   */
  unfollowPullRequest: (
    tx: Tx,
    key: FollowedKey,
    before?: number,
  ) => Promise<void>;
  /** The followed pull request, its row locked until the transaction ends, or null. */
  followedPullRequest: (
    tx: Tx,
    key: FollowedKey,
  ) => Promise<FollowedPull | null>;
  /**
   * The pull requests followed on artifacts where no run owns its pull
   * requests now, being going or in its merge step, in the order they were
   * last reported.
   */
  pullRequestsToRead: () => Promise<readonly FollowedPull[]>;
  /**
   * Inserts or replaces the run, and maps its waiting work item to it. A
   * second run holding the same artifact is refused, as a defect.
   */
  saveRun: (tx: Tx, run: ExecutionRun) => Promise<void>;
  lockLaunch: (tx: Tx, launch: string) => Promise<void>;
  launchHistory: (tx: Tx, launch: string) => Promise<readonly Event[]>;
  projectLaunch: (tx: Tx, launch: string, event: Event) => Promise<void>;
  managedLaunch: (tx: Tx, id: string) => Promise<ManagedLaunch | null>;
  managedLaunches: (tx: Tx) => Promise<readonly ManagedLaunch[]>;
  saveManagedLaunch: (tx: Tx, launch: ManagedLaunch) => Promise<void>;
}>;

export type WorkRequests<Tx> = Readonly<{
  /** Enqueues one `session.run` event in the transaction, with the Runner's attempt limit. */
  enqueue: (tx: Tx, event: Event) => Promise<void>;
}>;

export type Facts<Tx> = Readonly<{
  /** Writes the Orchestrator's facts in the transaction; a fact the contract refuses is a defect. */
  write: (tx: Tx, events: readonly Event[]) => Promise<void>;
  /** Every fact of an artifact, in order. */
  ofArtifact: (
    tx: Tx,
    artifact: string,
  ) => Promise<readonly ArtifactFact[] | FactReadRefused>;
  /**
   * Gives the reader a position after the last fact written when it has
   * none, so facts from before it first ran start nothing; returns its
   * position.
   */
  startAtEnd: (reader: string) => Promise<number>;
}>;

/** Content by hash, read-only: the Runner writes it. */
export type ContentStore = Readonly<{
  read: (
    hash: string,
  ) => Promise<
    | Readonly<{ kind: "found"; bytes: Uint8Array }>
    | Readonly<{ kind: "missing" }>
    | Readonly<{ kind: "mismatch" }>
    | Readonly<{ kind: "failed"; reason: string }>
  >;
}>;

/** The workspace folder, read each time the Orchestrator uses it, never written. */
export type Workspace = Readonly<{
  listeners: () => Promise<readonly WorkspaceFile[]>;
  executions: () => Promise<readonly WorkspaceFile[]>;
  services: () => Promise<readonly WorkspaceFile[]>;
  models: () => Promise<WorkspaceFile>;
  opencode: () => Promise<WorkspaceFile>;
  /** The names of the skills in `.opencode/skills/`. */
  skills: () => Promise<readonly string[]>;
  /** `orchestrator.yaml`, or null when there is none. */
  options: () => Promise<WorkspaceFile | null>;
  /** The text of `.env`, or null when there is none. */
  env: () => Promise<string | null | Readonly<{ unreadable: string }>>;
}>;

/**
 * Pull requests on the code host (specs/016-orchestrator/contracts/
 * code-host.md). A repository is named as its service declares it. No
 * answer holds the token.
 */
export type CodeHost = Readonly<{
  /** Why the code host cannot serve these repositories, such as a missing token; empty when it can. */
  problems: (repositories: readonly string[]) => Promise<readonly string[]>;
  /** The open pull request from the branch to the base, or null. */
  findOpen: (repository: string, branch: string, base: string) => Promise<Seen>;
  /** The unique open or merged pull request, null if none, or unreachable if unknown. */
  discover: (repository: string, branch: string, base: string) => Promise<Seen>;
  read: (
    repository: string,
    number: number,
  ) => Promise<PullRequest | Unreachable>;
  /** Whether the pull request is open, merged or closed, with who ended it and when when the host says. */
  readState: (
    repository: string,
    number: number,
  ) => Promise<PullState | Unreachable>;
  /** Brings the base into the pull request's branch, only at `head`. */
  updateBranch: (
    repository: string,
    number: number,
    head: string,
  ) => Promise<UpdateAnswer>;
  /** Merges the pull request, only at `head`. */
  merge: (
    repository: string,
    number: number,
    head: string,
    policy?: MergePolicy,
  ) => Promise<MergeAnswer>;
  /** Comments on the pull request, then closes it, even when the comment failed. */
  closePullRequest: (
    repository: string,
    number: number,
    comment: string,
  ) => Promise<CloseAnswer>;
  /** Deletes the branch; a branch already gone is deleted. */
  deleteBranch: (repository: string, branch: string) => Promise<DeleteAnswer>;
}>;

export type Clock = Readonly<{ now: () => string }>;

export type Ids = Readonly<{ next: () => string }>;

export type AlertDigest = Readonly<{ digest: (message: string) => string }>;

export type CapabilityPlugins = Readonly<{
  generation: () => Promise<string | null>;
  invoke: (request: PluginInvocation) => Promise<PluginResult>;
}>;
