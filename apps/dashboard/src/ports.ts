// The dashboard's one port, types only. Its real adapter is in `adapters/`, its
// in-memory fake and contract suite in `testing/` (docs/architecture/code.md).
import type {
  ContentBytes,
  ContentsRead,
  DbStatus,
  FactFilter,
  FactsRead,
  QueueRead,
  Read,
  ReaderRow,
} from "./domain/rows.ts";
import type { ArtifactRead, ArtifactsRead } from "./domain/artifacts.ts";
import type { ExecutionsRead, LaunchesRead } from "./domain/launches.ts";
import type { InstallationRead } from "./domain/installation.ts";
import type { TableInfo, TablePage, TableQuery } from "./domain/tables.ts";

/**
 * The development database, read only. Every function answers a `Read`: a
 * missing table, a changed column or a database that cannot be reached is a
 * problem value, never a thrown error.
 */
export type DevDatabase = Readonly<{
  /**
   * A cheap fingerprint of everything the board shows: equal while nothing
   * changed, different after a new fact, a claim, a lease renewal, an ended
   * attempt, a new content, a moved reader or a missing table.
   */
  stamp: () => Promise<string>;
  /** The database's clock and whether the session is read only. */
  status: () => Promise<Read<DbStatus>>;
  /** Facts newest first, filtered and limited, with totals and facets. */
  facts: (filter: FactFilter) => Promise<Read<FactsRead>>;
  /** The newest work items, their attempts and who last wrote facts for them. */
  queue: () => Promise<Read<QueueRead>>;
  /** Stored contents, newest cited first, with the first time and path that cited them. */
  contents: () => Promise<Read<ContentsRead>>;
  /** The first `maxBytes` of a content and its size, or null when no content has this hash. */
  content: (
    hash: string,
    maxBytes: number,
  ) => Promise<Read<ContentBytes | null>>;
  /** The fact readers' positions. */
  readers: () => Promise<Read<readonly ReaderRow[]>>;
  /** Studio's artifacts, newest changed first, with their flow and library in numbers. */
  artifacts: () => Promise<Read<ArtifactsRead>>;
  /**
   * One artifact with its flow runs, steps, versions and their files and
   * fields, comments, reactions, library and library actions, unmasked; null
   * when no artifact has this id.
   */
  artifact: (id: string) => Promise<Read<ArtifactRead | null>>;
  /**
   * The Orchestrator's executions, newest started first, with the facts about
   * them (stops, rollout waits, resolutions, merges), unmasked.
   */
  executions: () => Promise<Read<ExecutionsRead>>;
  /**
   * The managed launches with the approved rollout their execution froze,
   * their own facts newest first and the decisions people asked for, unmasked.
   */
  launches: () => Promise<Read<LaunchesRead>>;
  /** Every table of the schema, by name, with its rows counted and its size. */
  tables: () => Promise<Read<readonly TableInfo[]>>;
  /**
   * A page of one table's rows, newest first as `sortColumnsOf` decides,
   * binary columns as their size, unmasked; null when the schema has no such
   * table.
   */
  table: (query: TableQuery) => Promise<Read<TablePage | null>>;
}>;

/**
 * An installation's data folder, read only: its settings, versions, upgrade
 * journal and history, backups, the workspace's plugins, and the health of
 * the services its settings name. A folder that cannot be read is a problem
 * value, never a thrown error.
 */
export type InstallationFolder = Readonly<{
  read: () => Promise<Read<InstallationRead>>;
}>;
