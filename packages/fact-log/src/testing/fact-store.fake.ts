// An in-memory fact store that keeps the promises of the PostgreSQL adapter:
// one write lock held until the transaction ends, a lock per reader position,
// visibility only on commit, numbers with gaps after a rollback, a duplicate
// id that aborts the transaction, and wake-ups after a commit that stored
// facts. It passes the same contract suite (fact-store-suite.ts).
import type { StoredFact } from "../domain/reader.ts";
import type { Appended, WrittenFact } from "../domain/write.ts";
import type { FactStore } from "../ports.ts";

export type FakeTx = Readonly<{ id: number }>;

type TxState = {
  status: "open" | "aborted" | "lost" | "ended";
  facts: StoredFact[];
  positions: Map<string, number>;
  records: unknown[];
};

type Lock = Readonly<{
  acquire: (owner: FakeTx) => Promise<void>;
  release: (owner: FakeTx) => void;
}>;

function createLock(): Lock {
  let holder: FakeTx | undefined;
  const queue: { owner: FakeTx; grant: () => void }[] = [];
  return {
    async acquire(owner) {
      if (holder === owner) return;
      if (holder === undefined) {
        holder = owner;
        return;
      }
      await new Promise<void>((grant) => queue.push({ owner, grant }));
    },
    release(owner) {
      if (holder !== owner) return;
      const next = queue.shift();
      holder = next?.owner;
      next?.grant();
    },
  };
}

const lostCode = "FAKE_CONNECTION_LOST";

/**
 * An instant as PostgreSQL reads a timestamptz back: in UTC, with six
 * fractional digits.
 */
function utcMicroseconds(time: string): string {
  const parts = /^(.{19})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/.exec(time);
  if (!parts) return time;
  const [, seconds, fraction = "", zone] = parts;
  const utc = new Date(`${seconds}${zone}`).toISOString().slice(0, 19);
  return `${utc}.${fraction.padEnd(6, "0").slice(0, 6)}Z`;
}

/**
 * The read form of a fact as a database keeps it: uuids in lowercase and the
 * time in UTC with microseconds.
 */
function storedForm(
  order: number,
  fact: Readonly<Record<string, unknown>>,
): StoredFact {
  const stored: Record<string, unknown> = structuredClone({ ...fact, order });
  for (const key of ["id", "causedBy"])
    if (typeof stored[key] === "string")
      stored[key] = (stored[key] as string).toLowerCase();
  if (typeof stored.time === "string")
    stored.time = utcMicroseconds(stored.time);
  return stored as StoredFact;
}

function connectionLost(): Error {
  return Object.assign(new Error("the fake connection was lost"), {
    code: lostCode,
  });
}

export type FakeFactStore = Readonly<{
  store: FactStore<FakeTx>;
  /** Stages a value in `tx`, kept only if the transaction commits: a handler's own work. */
  record: (tx: FakeTx, value: unknown) => void;
  /** Values recorded by committed transactions, in commit order. */
  records: () => readonly unknown[];
  /** Stores a fact as it is, bypassing the contract, with no wake-up. */
  insertRaw: (fact: Readonly<Record<string, unknown>>) => number;
  /** Every committed fact. */
  facts: () => readonly StoredFact[];
  /** A committed reader position, or null. */
  positionOf: (reader: string) => number | null;
  /** Makes `tx` lose its connection: every later use of it fails as lost. */
  loseConnection: (tx: FakeTx) => void;
  /** Makes the next `listen` fail as a lost connection. */
  failNextListen: () => void;
  /** Wakes every listener without a new fact. */
  wake: () => void;
  /** How many listeners are listening. */
  listeners: () => number;
  /** How many calls to `append` reached the store. */
  appends: () => number;
}>;

export function createFakeFactStore(): FakeFactStore {
  const committed: StoredFact[] = [];
  const positions = new Map<string, number>();
  const records: unknown[] = [];
  const listeners = new Set<() => void>();
  const states = new Map<FakeTx, TxState>();
  const writeLock = createLock();
  const positionLocks = new Map<string, Lock>();
  const heldPositions = new Map<FakeTx, Set<string>>();
  let lastOrder = 0;
  let nextTx = 0;
  let listenFailures = 0;
  let appendCalls = 0;

  function state(tx: FakeTx): TxState {
    const found = states.get(tx);
    if (!found) throw new Error("unknown fake transaction");
    if (found.status === "lost") throw connectionLost();
    if (found.status === "aborted")
      throw Object.assign(new Error("current transaction is aborted"), {
        code: "25P02",
      });
    if (found.status === "ended") throw new Error("the transaction ended");
    return found;
  }

  function positionLock(reader: string): Lock {
    let lock = positionLocks.get(reader);
    if (!lock) {
      lock = createLock();
      positionLocks.set(reader, lock);
    }
    return lock;
  }

  function end(tx: FakeTx) {
    const found = states.get(tx);
    if (found && found.status !== "lost") found.status = "ended";
    writeLock.release(tx);
    for (const reader of heldPositions.get(tx) ?? [])
      positionLock(reader).release(tx);
    heldPositions.delete(tx);
  }

  function notify() {
    setTimeout(() => {
      for (const listener of [...listeners]) listener();
    }, 0);
  }

  const store: FactStore<FakeTx> = {
    async transaction<T>(
      work: (tx: FakeTx) => Promise<Readonly<{ commit: boolean; result: T }>>,
    ): Promise<T> {
      nextTx += 1;
      const tx: FakeTx = { id: nextTx };
      const txState: TxState = {
        status: "open",
        facts: [],
        positions: new Map(),
        records: [],
      };
      states.set(tx, txState);
      let answer: Readonly<{ commit: boolean; result: T }>;
      try {
        answer = await work(tx);
      } catch (error) {
        end(tx);
        throw error;
      }
      if (!answer.commit && txState.status !== "lost") {
        end(tx);
        return answer.result;
      }
      if (txState.status === "lost") {
        end(tx);
        throw connectionLost();
      }
      if (txState.status === "aborted") {
        end(tx);
        throw Object.assign(
          new Error("the transaction was aborted and rolled back"),
          { code: "TRANSACTION_ROLLED_BACK" },
        );
      }
      committed.push(...txState.facts);
      for (const [reader, order] of txState.positions)
        positions.set(reader, order);
      records.push(...txState.records);
      end(tx);
      if (txState.facts.length > 0) notify();
      return answer.result;
    },

    async append(tx, facts: readonly WrittenFact[]) {
      appendCalls += 1;
      state(tx);
      await writeLock.acquire(tx);
      const txState = state(tx);
      const stored = new Set(
        [...committed, ...txState.facts].map((fact) =>
          String(fact.id).toLowerCase(),
        ),
      );
      // An id already stored, or repeated in this call, is a duplicate.
      const duplicate = facts.find((fact) => {
        const key = fact.id.toLowerCase();
        if (stored.has(key)) return true;
        stored.add(key);
        return false;
      });
      if (duplicate) {
        txState.status = "aborted";
        return { ok: false, duplicateId: duplicate.id.toLowerCase() };
      }
      const appended: Appended[] = [];
      for (const fact of facts) {
        lastOrder += 1;
        txState.facts.push(storedForm(lastOrder, fact));
        appended.push({ id: fact.id, order: lastOrder });
      }
      return { ok: true, appended };
    },

    async lockPosition(tx, reader) {
      state(tx);
      await positionLock(reader).acquire(tx);
      let held = heldPositions.get(tx);
      if (!held) {
        held = new Set();
        heldPositions.set(tx, held);
      }
      held.add(reader);
      const txState = state(tx);
      const staged = txState.positions.get(reader);
      if (staged !== undefined) return staged;
      const position = positions.get(reader) ?? 0;
      txState.positions.set(reader, position);
      return position;
    },

    async nextFact(tx, after) {
      const txState = state(tx);
      const next = [...committed, ...txState.facts]
        .filter((fact) => fact.order > after)
        .sort((a, b) => a.order - b.order)[0];
      return next ? (structuredClone(next) as StoredFact) : null;
    },

    async ofArtifact(tx, artifact) {
      return [...committed, ...state(tx).facts]
        .filter((fact) => fact.artifact === artifact)
        .map((fact) => structuredClone(fact) as StoredFact);
    },

    async ofFlowRun(tx, flowRun) {
      return [...committed, ...state(tx).facts]
        .filter((fact) => fact.flowRun === flowRun)
        .map((fact) => structuredClone(fact) as StoredFact);
    },

    async pending(tx, reader, artifact, causes) {
      const txState = state(tx);
      const position =
        txState.positions.get(reader) ?? positions.get(reader) ?? 0;
      return [...committed, ...txState.facts]
        .filter(
          (fact) =>
            fact.order > position &&
            (fact.artifact === artifact ||
              (typeof fact.causedBy === "string" &&
                causes.includes(fact.causedBy))),
        )
        .map((fact) => structuredClone(fact) as StoredFact);
    },

    async startAtEnd(reader) {
      return store.transaction(async (tx) => {
        await store.lockPosition(tx, reader);
        const txState = state(tx);
        const position = positions.get(reader) ?? committed.at(-1)?.order ?? 0;
        txState.positions.set(reader, position);
        return { commit: true, result: position };
      });
    },

    async movePosition(tx, reader, order) {
      const txState = state(tx);
      if (!heldPositions.get(tx)?.has(reader))
        throw new Error(`position of "${reader}" is not locked`);
      txState.positions.set(reader, order);
    },

    async isAlive(tx) {
      return states.get(tx)?.status !== "lost";
    },

    isConnectionLost: (error) =>
      typeof error === "object" &&
      error !== null &&
      (error as { code?: unknown }).code === lostCode,

    async listen(onWake) {
      if (listenFailures > 0) {
        listenFailures -= 1;
        throw connectionLost();
      }
      const listener = () => onWake();
      listeners.add(listener);
      return async () => {
        listeners.delete(listener);
      };
    },
  };

  return {
    store,
    record(tx, value) {
      state(tx).records.push(value);
    },
    records: () => [...records],
    insertRaw(fact) {
      lastOrder += 1;
      committed.push(storedForm(lastOrder, fact));
      return lastOrder;
    },
    facts: () => committed.map((fact) => structuredClone(fact) as StoredFact),
    positionOf: (reader) => positions.get(reader) ?? null,
    loseConnection(tx) {
      const found = states.get(tx);
      if (found) found.status = "lost";
    },
    failNextListen() {
      listenFailures += 1;
    },
    wake() {
      for (const listener of [...listeners]) listener();
    },
    listeners: () => listeners.size,
    appends: () => appendCalls,
  };
}
