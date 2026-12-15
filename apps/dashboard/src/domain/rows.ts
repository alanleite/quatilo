// What the dashboard reads from the development database, as plain rows. Times
// are ISO strings; bigint numbers are strings.

export type ProblemKind =
  | "missing-table"
  | "changed-column"
  | "missing-schema"
  | "unreachable"
  | "timeout"
  | "read-only"
  | "error";

/** Why a part of the database could not be read. */
export type Problem = Readonly<{
  kind: ProblemKind;
  code: string | null;
  message: string;
}>;

/** One read: its data, or the problem that stopped it. */
export type Read<T> =
  | Readonly<{ ok: true; data: T }>
  | Readonly<{ ok: false; problem: Problem }>;

export const ok = <T>(data: T): Read<T> => ({ ok: true, data });
export const failed = <T>(problem: Problem): Read<T> => ({
  ok: false,
  problem,
});

export type DbStatus = Readonly<{
  now: string;
  readOnly: boolean;
  version: string;
}>;

export type FactFilter = Readonly<{
  type: string | null;
  producer: string | null;
  limit: number;
}>;

export type FactRow = Readonly<{
  order: string;
  id: string;
  type: string;
  version: number;
  time: string;
  producer: string;
  actorKind: string;
  actorId: string;
  artifact: string | null;
  artifactVersion: string | null;
  flowRun: string | null;
  causedBy: string | null;
  payload: unknown;
}>;

export type Facet = Readonly<{ type: string; producer: string; count: number }>;

export type FactsRead = Readonly<{
  total: number;
  /** The highest order number stored, whatever the filter; null when there is no fact. */
  lastOrder: string | null;
  facets: readonly Facet[];
  rows: readonly FactRow[];
}>;

export type WorkItemRow = Readonly<{
  seq: string;
  id: string;
  type: string;
  producer: string;
  actorId: string;
  artifact: string | null;
  flowRun: string | null;
  causedBy: string | null;
  payload: unknown;
  enqueuedAt: string;
  state: string;
  attempt: number;
  failedAttempts: number;
  leaseEndsAt: string | null;
  /**
   * The item's place, counting from 1, among the items of its flow run with
   * the same skill, by seq over the whole table (not only the items read).
   */
  flowOrdinal: number;
}>;

export type AttemptRow = Readonly<{
  itemId: string;
  attempt: number;
  claimedAt: string;
  leaseEndsAt: string;
  endedAt: string | null;
  ending: string | null;
  diagnostic: string | null;
  /**
   * Columns of the attempt beyond those above, such as who claimed it once
   * the queue records it; empty while the table has no other column.
   */
  extra: Readonly<Record<string, unknown>>;
}>;

export type StepRow = Readonly<{ type: string; time: string }>;

/** What the facts of one attempt of a run say, gathered by item and attempt. */
export type RunFactsRow = Readonly<{
  itemId: string;
  attempt: number;
  /** The place of the last run.place-taken, as text. */
  place: string | null;
  /** `kind:id` of the attempt's first fact other than the one that ends it. */
  actor: string | null;
  /** The payload of the last run.attempt-ended. */
  ended: unknown;
  /** The evidence hash of the last run.evidence-stored. */
  evidence: string | null;
  /** The problems of the last run.refused. */
  problems: unknown;
  /** The payload of the last run.model-fallback. */
  fallback: unknown;
  steps: readonly StepRow[];
}>;

export type StateCount = Readonly<{ state: string; count: number }>;

export type QueueRead = Readonly<{
  states: readonly StateCount[];
  items: readonly WorkItemRow[];
  attempts: readonly AttemptRow[];
  runFacts: Read<readonly RunFactsRow[]>;
}>;

export type ContentRow = Readonly<{
  hash: string;
  size: number;
  maybeText: boolean;
  firstSeen: string | null;
  path: string | null;
}>;

export type ContentsRead = Readonly<{
  total: number;
  bytes: number;
  rows: readonly ContentRow[];
  /** Why first-seen times and paths are missing, when the citing tables could not be read. */
  citations: Problem | null;
}>;

export type ContentBytes = Readonly<{ size: number; head: Uint8Array }>;

export type ReaderRow = Readonly<{ reader: string; lastOrder: string }>;

/** The tables the dashboard reads, by name inside the schema. */
export type TableNames = Readonly<{
  facts: string;
  readerPositions: string;
  workItems: string;
  workAttempts: string;
  contents: string;
  artifacts: string;
  flowRuns: string;
  steps: string;
  versions: string;
  versionFiles: string;
  versionFields: string;
  comments: string;
  reactions: string;
  artifactFiles: string;
  artifactFileActions: string;
  executionRuns: string;
  managedLaunches: string;
  launchFacts: string;
}>;

export const quatiloTables: TableNames = {
  facts: "facts",
  readerPositions: "reader_positions",
  workItems: "work_items",
  workAttempts: "work_attempts",
  contents: "contents",
  artifacts: "artifacts",
  flowRuns: "flow_runs",
  steps: "steps",
  versions: "versions",
  versionFiles: "version_files",
  versionFields: "version_fields",
  comments: "comments",
  reactions: "reactions",
  artifactFiles: "artifact_files",
  artifactFileActions: "artifact_file_actions",
  executionRuns: "execution_runs",
  managedLaunches: "managed_launches",
  launchFacts: "launch_facts",
};

export const queueItemLimit = 200;
export const contentLimit = 300;
export const contentReadLimit = 512 * 1024;
/** The largest content, or set of contents in one zip, a download sends. */
export const downloadLimit = 64 * 1024 * 1024;
/** The most files one zip holds. */
export const zipFileLimit = 200;
