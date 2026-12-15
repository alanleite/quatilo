// One in-memory database the fakes of StudioStore, WorkRequests and Facts
// share (specs/007-studio/research.md R13): transactions run one at a time,
// each on a copy of the state, kept only when it commits.

import type { ArtifactEvent } from "../domain/artifact-events.ts";
import type {
  ArtifactFile,
  LibraryAction,
  LibraryOperation,
} from "../domain/library.ts";
import type { Artifact } from "../domain/run.ts";

export type FakeState = {
  artifacts: Map<string, Artifact>;
  revisions: Map<string, number>;
  updatedAt: Map<string, string>;
  collectionRevision: number;
  libraryFiles: Map<string, ArtifactFile>;
  libraryActions: LibraryAction[];
  libraryOperations: LibraryOperation[];
  contents: Map<string, Uint8Array>;
  facts: Readonly<Record<string, unknown>>[];
  artifactEvents: ArtifactEvent[];
  finishedWork: Set<string>;
  readerPositions: Map<string, number>;
  work: Readonly<{
    event: Readonly<Record<string, unknown>>;
    attemptLimit: number;
  }>[];
};

export type FakeTx = Readonly<{ state: FakeState }>;

export type FakeDatabase = Readonly<{
  transaction: <T>(
    work: (tx: FakeTx) => Promise<Readonly<{ commit: boolean; result: T }>>,
  ) => Promise<T>;
  /** The committed state, as a copy. */
  committed: () => FakeState;
}>;

const empty = (): FakeState => ({
  artifacts: new Map(),
  revisions: new Map(),
  updatedAt: new Map(),
  collectionRevision: 0,
  libraryFiles: new Map(),
  libraryActions: [],
  libraryOperations: [],
  contents: new Map(),
  facts: [],
  artifactEvents: [],
  finishedWork: new Set(),
  readerPositions: new Map(),
  work: [],
});

export function createFakeDatabase(): FakeDatabase {
  let state = empty();
  let queue: Promise<unknown> = Promise.resolve();
  return {
    transaction(work) {
      const run = queue.then(async () => {
        const tx = { state: structuredClone(state) };
        const { commit, result } = await work(tx);
        if (commit) state = tx.state;
        return result;
      });
      queue = run.catch(() => {});
      return run;
    },
    committed: () => structuredClone(state),
  };
}
