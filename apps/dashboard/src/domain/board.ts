// Turns what was read into what the page shows: secrets masked, leases judged
// against the database's clock, attempts under their items, facts by run and
// the runs timeline.
import { mask, maskText } from "./mask.ts";
import {
  type AttemptRow,
  type ContentsRead,
  type DbStatus,
  type FactFilter,
  type FactRow,
  type FactsRead,
  failed,
  ok,
  type Problem,
  type QueueRead,
  type Read,
  type ReaderRow,
  type RunFactsRow,
  type StateCount,
  type WorkItemRow,
} from "./rows.ts";
import { type Timeline, timelineOf } from "./timeline.ts";

/** Seconds before a lease ends from which the page warns. */
export const endingSoonSeconds = 30;

export type LeaseStatus = "none" | "active" | "ending" | "expired";

export type Lease = Readonly<{
  status: LeaseStatus;
  secondsLeft: number | null;
}>;

export function leaseOf(
  state: string,
  leaseEndsAt: string | null,
  now: string,
): Lease {
  if (state !== "claimed" || leaseEndsAt === null)
    return { status: "none", secondsLeft: null };
  const secondsLeft = (Date.parse(leaseEndsAt) - Date.parse(now)) / 1000;
  const status: LeaseStatus =
    secondsLeft <= 0
      ? "expired"
      : secondsLeft < endingSoonSeconds
        ? "ending"
        : "active";
  return { status, secondsLeft: Math.round(secondsLeft) };
}

export type Run = Readonly<{
  causedBy: string | null;
  count: number;
  firstTime: string;
  lastTime: string;
  lastType: string;
  orders: readonly string[];
}>;

/** Facts grouped by `caused_by`, the run they belong to, newest run first. */
export function groupByRun(facts: readonly FactRow[]): readonly Run[] {
  const keys = [...new Set(facts.map((fact) => fact.causedBy))];
  const runs = keys.map((causedBy): Run => {
    const members = facts.filter((fact) => fact.causedBy === causedBy);
    const newest = members.reduce((a, b) =>
      BigInt(b.order) > BigInt(a.order) ? b : a,
    );
    const times = members.map((fact) => fact.time).toSorted();
    return {
      causedBy,
      count: members.length,
      firstTime: times[0] ?? newest.time,
      lastTime: times.at(-1) ?? newest.time,
      lastType: newest.type,
      orders: members.map((fact) => fact.order),
    };
  });
  return runs.toSorted((a, b) => (a.lastTime < b.lastTime ? 1 : -1));
}

export type ItemView = WorkItemRow &
  Readonly<{
    lease: Lease;
    attempts: readonly AttemptRow[];
  }>;

export type QueueView = Readonly<{
  total: number;
  states: readonly StateCount[];
  items: readonly ItemView[];
  expired: number;
  /** Why the facts of each attempt are missing, when they could not be read. */
  runFacts: Problem | null;
}>;

const maskedAttempt = (attempt: AttemptRow): AttemptRow => ({
  ...attempt,
  diagnostic: attempt.diagnostic === null ? null : maskText(attempt.diagnostic),
  extra: mask(attempt.extra) as Readonly<Record<string, unknown>>,
});

const maskedRunFacts = (row: RunFactsRow): RunFactsRow => ({
  ...row,
  ended: mask(row.ended),
  problems: mask(row.problems),
  fallback: mask(row.fallback),
});

export function queueView(queue: QueueRead, now: string): QueueView {
  const items = queue.items.map(
    (item): ItemView => ({
      ...item,
      payload: mask(item.payload),
      lease: leaseOf(item.state, item.leaseEndsAt, now),
      attempts: queue.attempts
        .filter((attempt) => attempt.itemId === item.id)
        .map(maskedAttempt),
    }),
  );
  return {
    total: queue.states.reduce((sum, state) => sum + state.count, 0),
    states: queue.states,
    items,
    expired: items.filter((item) => item.lease.status === "expired").length,
    runFacts: queue.runFacts.ok ? null : queue.runFacts.problem,
  };
}

export type FactsView = FactsRead & Readonly<{ runs: readonly Run[] }>;

export function factsView(facts: FactsRead): FactsView {
  const rows = facts.rows.map((fact) => ({
    ...fact,
    payload: mask(fact.payload),
  }));
  return { ...facts, rows, runs: groupByRun(rows) };
}

export type ReaderView = ReaderRow & Readonly<{ behind: string | null }>;

export type Board = Readonly<{
  db: Read<DbStatus>;
  facts: Read<FactsView>;
  queue: Read<QueueView>;
  timeline: Read<Timeline>;
  contents: Read<ContentsRead>;
  readers: Read<readonly ReaderView[]>;
}>;

/** The timeline of the queue read, with masked payloads and content sizes. */
export function boardTimeline(
  queue: QueueRead,
  contents: Read<ContentsRead>,
  now: string,
): Timeline {
  return timelineOf({
    items: queue.items.map((item) => ({
      ...item,
      payload: mask(item.payload),
    })),
    attempts: queue.attempts.map(maskedAttempt),
    runFacts: queue.runFacts.ok ? queue.runFacts.data.map(maskedRunFacts) : [],
    sizes: new Map(
      contents.ok ? contents.data.rows.map((row) => [row.hash, row.size]) : [],
    ),
    now,
  });
}

export type BoardInput = Readonly<{
  status: Read<DbStatus>;
  facts: Read<FactsRead>;
  queue: Read<QueueRead>;
  contents: Read<ContentsRead>;
  readers: Read<readonly ReaderRow[]>;
}>;

const lastOrder = (facts: Read<FactsRead>): bigint | null => {
  if (!facts.ok) return null;
  return BigInt(facts.data.lastOrder ?? "0");
};

export function buildBoard(input: BoardInput): Board {
  if (!input.status.ok) {
    const problem = input.status.problem;
    return {
      db: input.status,
      facts: failed(problem),
      queue: failed(problem),
      timeline: failed(problem),
      contents: failed(problem),
      readers: failed(problem),
    };
  }
  const now = input.status.data.now;
  const newest = lastOrder(input.facts);
  return {
    db: input.status,
    facts: input.facts.ok
      ? ok(factsView(input.facts.data))
      : failed(input.facts.problem),
    queue: input.queue.ok
      ? ok(queueView(input.queue.data, now))
      : failed(input.queue.problem),
    timeline: input.queue.ok
      ? ok(boardTimeline(input.queue.data, input.contents, now))
      : failed(input.queue.problem),
    contents: input.contents,
    readers: input.readers.ok
      ? ok(
          input.readers.data.map((reader) => ({
            ...reader,
            behind:
              newest === null
                ? null
                : String(
                    newest > BigInt(reader.lastOrder)
                      ? newest - BigInt(reader.lastOrder)
                      : 0n,
                  ),
          })),
        )
      : failed(input.readers.problem),
  };
}

export const defaultFactLimit = 300;
export const maxFactLimit = 1000;

/** The facts filter from query parameters: blanks mean no filter, the limit is bounded. */
export function factFilterOf(
  type: string | null,
  producer: string | null,
  limit: string | null,
): FactFilter {
  const asked = Number.parseInt(limit ?? "", 10);
  return {
    type: type?.trim() ? type.trim() : null,
    producer: producer?.trim() ? producer.trim() : null,
    limit: Number.isFinite(asked)
      ? Math.min(Math.max(asked, 1), maxFactLimit)
      : defaultFactLimit,
  };
}
