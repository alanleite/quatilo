// What the ports report: plain data the domain decides on.
import { contentHashPattern } from "@quatilo/contracts";

/** A moment from the Clock port: ISO time and milliseconds since the epoch. */
export type Instant = Readonly<{ iso: string; epochMs: number }>;

/** A content hash: `sha256:` followed by 64 lowercase hexadecimal characters. */
export const isContentHash = (value: string): boolean =>
  contentHashPattern.test(value);

export type ContentRead =
  | Readonly<{ kind: "found"; bytes: Uint8Array }>
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "mismatch" }>
  | Readonly<{ kind: "failed"; reason: string }>;

export type ContentWrite =
  | Readonly<{ kind: "written"; hash: string }>
  | Readonly<{ kind: "failed"; reason: string }>;

export type StepRead =
  | Readonly<{ kind: "read"; raw: unknown }>
  | Readonly<{ kind: "unreadable"; reason: string }>;

/** One step to run: the step request as read, and its work item when it came from the queue. */
export type WorkClaim = Readonly<{
  step: StepRead;
  /** The work item and its attempt; null for a local step file. */
  item: Readonly<{
    id: string;
    attempt: number;
    flowRun: string | null;
  }> | null;
  /**
   * The lease: the claimer's own clock just before the claim, and the time
   * left as the queue measured it; null when there is no lease.
   */
  lease: Readonly<{ startedAt: number; leftMs: number }> | null;
}>;

export type Renewal =
  | Readonly<{ kind: "renewed"; leftMs: number | null }>
  /** The attempt no longer holds its item. */
  | Readonly<{ kind: "refused" }>
  | Readonly<{ kind: "failed"; reason: string }>;

export type ResultWrite =
  | Readonly<{ kind: "written" }>
  /** A local result file already exists. */
  | Readonly<{ kind: "exists" }>
  /** The queue already recorded this attempt's result. */
  | Readonly<{ kind: "already" }>
  /** The attempt no longer holds its item: the result is not recorded. */
  | Readonly<{ kind: "refused" }>
  | Readonly<{ kind: "failed"; reason: string }>;

/** A held place under the limit on runs at the same time. */
export type Place = Readonly<{ index: number }>;

export type FolderCreate =
  | Readonly<{ kind: "created"; path: string }>
  /** A folder with this name already exists; it was not touched. */
  | Readonly<{ kind: "taken" }>
  | Readonly<{ kind: "failed"; reason: string }>
  /** An input file's content could not be read from the store. */
  | Readonly<{
      kind: "content";
      hash: string;
      problem: "missing" | "mismatch" | "failed";
    }>;

export type ContainerState =
  /**
   * `oomKilled`: the memory limit was passed and a process inside was killed,
   * while the container itself still runs (Docker keeps it running when the
   * killed process is not its first).
   */
  | Readonly<{ kind: "running"; oomKilled: boolean }>
  | Readonly<{ kind: "exited"; oomKilled: boolean }>
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "unknown" }>;

export type StartResult =
  | Readonly<{ kind: "started"; endpoint: string }>
  | Readonly<{ kind: "start-failed"; reason: string }>;

/** The options Docker reports for a container, read back to prove them. */
export type ContainerOptions = Readonly<{
  readOnlyRoot: boolean;
  capDrop: readonly string[];
  noNewPrivileges: boolean;
  memoryBytes: number;
  memorySwapBytes: number;
  nanoCpus: number;
  pidsLimit: number;
  tmpfs: readonly string[];
  mounts: readonly Readonly<{ target: string; readOnly: boolean }>[];
  portHosts: readonly string[];
  labels: Readonly<Record<string, string>>;
  /** The `uid:gid` the container runs as. */
  user: string;
}>;

/** One page of a list OpenCode's server returns, with the cursor of the next. */
export type ListPage<T> = Readonly<{
  data: readonly T[];
  cursor?: Readonly<{ next?: string | null }> | null;
}>;

/**
 * Every item of a paged list, reading `page` from the first page (cursor
 * null) and then each next cursor. OpenCode gives a next cursor until a page
 * comes back empty, so an empty page or a missing cursor ends the list.
 */
export async function allPages<T>(
  page: (cursor: string | null) => Promise<ListPage<T> | "failed">,
): Promise<readonly T[] | "failed"> {
  const read = async (
    cursor: string | null,
    found: readonly T[],
  ): Promise<readonly T[] | "failed"> => {
    const got = await page(cursor);
    if (got === "failed") return "failed";
    const all = [...found, ...got.data];
    const next = got.cursor?.next;
    return got.data.length > 0 && typeof next === "string" && next !== ""
      ? read(next, all)
      : all;
  };
  return read(null, []);
}

/** Where an OpenCode server answers, and the password the Runner gave it. */
export type Connection = Readonly<{ endpoint: string; password: string }>;

export type Usage = Readonly<{ inputTokens: number; outputTokens: number }>;

export type SessionRecord = Readonly<{
  id: string;
  parentId: string | null;
  agent: string | null;
  model: string | null;
  usage: Usage | null;
  /** OpenCode reported the session ended in failure. */
  failed: boolean;
  /** Assistant messages that carry no token counts. */
  answersWithoutTokens: number;
  messages: unknown;
}>;

export type SendResult =
  | Readonly<{ kind: "sent" }>
  | Readonly<{ kind: "send-failed"; arrivalUnknown: boolean }>;
