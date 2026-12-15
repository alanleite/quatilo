// The fact log's ports, types only: records of functions passed as
// parameters. Each has a real adapter in `adapters/`, an in-memory fake in
// `testing/<port>.fake.ts` and a contract suite in `testing/<port>.contract.ts`
// that both pass (docs/architecture/code.md).
import type { StoredFact } from "./domain/reader.ts";
import type { AppendResult, WrittenFact } from "./domain/write.ts";

/**
 * Where facts and reader positions are stored. `Tx` is the store's
 * transaction, which the caller also uses for its own changes.
 */
export type FactStore<Tx> = Readonly<{
  /**
   * Runs `work` in one transaction and returns its `result`: commits when it
   * answers `commit: true`, rolls back when it answers `commit: false` or
   * throws (a defect or a lost connection, which it rethrows).
   */
  transaction: <T>(
    work: (tx: Tx) => Promise<Readonly<{ commit: boolean; result: T }>>,
  ) => Promise<T>;
  /**
   * Stores already validated facts after taking the write lock, so facts
   * become visible in the order of their numbers, and wakes listeners on
   * commit. An id already stored, or repeated in the call, stores nothing and
   * leaves the transaction unable to commit.
   */
  append: (tx: Tx, facts: readonly WrittenFact[]) => Promise<AppendResult>;
  /** Locks a reader's position until the transaction ends and returns it; 0 before the first fact. */
  lockPosition: (tx: Tx, reader: string) => Promise<number>;
  /** The first stored fact after `order`, in the read form, or null. */
  nextFact: (tx: Tx, after: number) => Promise<StoredFact | null>;
  ofArtifact: (tx: Tx, artifact: string) => Promise<readonly StoredFact[]>;
  ofFlowRun: (tx: Tx, flowRun: string) => Promise<readonly StoredFact[]>;
  pending: (
    tx: Tx,
    reader: string,
    artifact: string,
    causes: readonly string[],
  ) => Promise<readonly StoredFact[]>;
  startAtEnd: (reader: string) => Promise<number>;
  /** Sets a position locked in the same transaction. */
  movePosition: (tx: Tx, reader: string, order: number) => Promise<void>;
  /** False when the transaction's connection is lost. */
  isAlive: (tx: Tx) => Promise<boolean>;
  /** Whether a thrown error means the connection was lost, so the outcome is unknown. */
  isConnectionLost: (error: unknown) => boolean;
  /** Calls `onWake` after each commit that stored facts; returns how to stop. */
  listen: (onWake: () => void) => Promise<() => Promise<void>>;
}>;

/** Time, at the edge. */
export type Clock = Readonly<{
  /** Resolves after `ms`, or as soon as `cancel` aborts. Never rejects. */
  sleep: (ms: number, cancel: AbortSignal) => Promise<void>;
}>;
