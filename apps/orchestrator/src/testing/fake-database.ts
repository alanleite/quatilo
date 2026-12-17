// One in-memory database the fakes of OrchestratorStore, WorkRequests and
// Facts share: transactions run one at a time, each on a copy of the state,
// kept only when it commits.
import type { Event } from "../domain/facts.ts";
import type { FollowedPull } from "../domain/follow.ts";
import type { ManagedLaunch } from "../domain/managed-launch.ts";
import type { ExecutionRun } from "../domain/run.ts";

export type StoredFact = Readonly<{ order: number; event: Event }>;

export type FakeState = {
  runs: Map<string, ExecutionRun>;
  workItems: Map<string, string>;
  facts: StoredFact[];
  work: Event[];
  positions: Map<string, number>;
  archivedArtifacts: Set<string>;
  knownArtifacts: Set<string>;
  launches: Map<string, Event[]>;
  managedLaunches: Map<string, ManagedLaunch>;
  /** The followed pull requests by their key. */
  followed: Map<string, FollowedPull>;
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
  runs: new Map(),
  workItems: new Map(),
  facts: [],
  work: [],
  positions: new Map(),
  archivedArtifacts: new Set(),
  knownArtifacts: new Set(),
  launches: new Map(),
  managedLaunches: new Map(),
  followed: new Map(),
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
