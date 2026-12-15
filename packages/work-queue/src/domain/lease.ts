// Every transition of a work item, as a pure decision (spec 005, FR-006 to
// FR-012; data-model.md, State machine of an item). Each takes the item and
// its attempts as locked and read by the store, with the database's time, and
// returns the change to save and the answer. Times are milliseconds since the
// epoch, read from the database's clock.

export type ItemState = "waiting" | "claimed" | "completed" | "given-up";

export type AttemptEnding = "completed" | "failed" | "lease-expired";

export type AttemptRow = Readonly<{
  attempt: number;
  claimedAt: number;
  leaseEndsAt: number;
  endedAt: number | null;
  ending: AttemptEnding | null;
  diagnostic: string | null;
  /** Who claimed the attempt, as the claimer gave it; null only for attempts claimed before claimers were recorded. */
  claimedBy: string | null;
}>;

export type ItemRow = Readonly<{
  id: string;
  /** The claim order: the oldest first. */
  seq: number;
  /** The work item in the written form, as it was enqueued. */
  event: Readonly<Record<string, unknown>>;
  state: ItemState;
  /** The current attempt's number; 0 before the first claim. */
  attempt: number;
  leaseEndsAt: number | null;
  failedAttempts: number;
  /** The requester's own attempt limit, or null to use the taker's. */
  attemptLimit: number | null;
}>;

/** The limit an item has: its requester's, never above the taker's. */
export const limitOf = (item: ItemRow, takerLimit: number): number =>
  item.attemptLimit === null
    ? takerLimit
    : Math.min(item.attemptLimit, takerLimit);

/** An item locked in a transaction, its attempts in order and the database's time, read after the lock. */
export type LockedItem = Readonly<{
  item: ItemRow;
  attempts: readonly AttemptRow[];
  now: number;
}>;

/** What to save: the item's new state, and the attempt rows that are new or changed. */
export type ItemChange = Readonly<{
  id: string;
  state: ItemState;
  attempt: number;
  leaseEndsAt: number | null;
  failedAttempts: number;
  attempts: readonly AttemptRow[];
}>;

/** How one attempt ended, as the facts of an ended item list it. */
export type AttemptEnd = Readonly<{
  attempt: number;
  ending: AttemptEnding;
  diagnostic: string | null;
  claimedBy: string | null;
}>;

/** The item's event in the read form, its claim order as `order`. */
export const readForm = (item: ItemRow): Readonly<Record<string, unknown>> => ({
  order: item.seq,
  ...item.event,
});

/** Every ended attempt, in order. */
export const endingsOf = (
  attempts: readonly AttemptRow[],
): readonly AttemptEnd[] =>
  attempts
    .filter((a) => a.ending !== null)
    .toSorted((a, b) => a.attempt - b.attempt)
    .map((a) => ({
      attempt: a.attempt,
      ending: a.ending as AttemptEnding,
      diagnostic: a.diagnostic,
      claimedBy: a.claimedBy,
    }));

const replaceAttempt = (
  attempts: readonly AttemptRow[],
  row: AttemptRow,
): readonly AttemptRow[] =>
  attempts.some((a) => a.attempt === row.attempt)
    ? attempts.map((a) => (a.attempt === row.attempt ? row : a))
    : [...attempts, row];

/** Whether an item can be claimed now: waiting, or claimed with its lease run out. */
export const isClaimable = (item: ItemRow, now: number): boolean =>
  item.state === "waiting" ||
  (item.state === "claimed" &&
    item.leaseEndsAt !== null &&
    item.leaseEndsAt <= now);

/** An attempt that a claim ended because its lease ran out. */
export type ExpiredAttempt = Readonly<{
  /** The item's event in the read form. */
  event: Readonly<Record<string, unknown>>;
  attempt: number;
  /** Who claimed the attempt that ran out. */
  claimedBy: string | null;
  /** `waiting` when the item goes on, `given-up` when this was its last attempt. */
  item: "waiting" | "given-up";
  /** Every attempt's ending, when the item was given up. */
  attempts: readonly AttemptEnd[] | null;
}>;

/** A claimed item: the attempt it starts and its lease. */
export type ClaimedItem = Readonly<{
  id: string;
  /** The item's event in the read form. */
  event: Readonly<Record<string, unknown>>;
  attempt: number;
  leaseEndsAt: number;
  /** The lease's length as the database measured it, so the taker never compares clocks. */
  leftMs: number;
}>;

export type ClaimDecision = Readonly<{
  change: ItemChange | null;
  expired: ExpiredAttempt | null;
  claimed: ClaimedItem | null;
}>;

/**
 * A claim of a locked item: a claimed item whose lease ran out first ends
 * that attempt as `lease-expired` and counts it; at the limit the item is
 * given up and nothing is claimed; otherwise a new attempt starts with a
 * full lease, recorded as claimed by `claimer`.
 */
export function decideClaim(
  locked: LockedItem,
  options: Readonly<{ leaseMs: number; attemptLimit: number; claimer: string }>,
): ClaimDecision {
  const { item, now } = locked;
  if (!isClaimable(item, now))
    return { change: null, expired: null, claimed: null };
  const expiring = item.state === "claimed";
  const current = locked.attempts.find((a) => a.attempt === item.attempt);
  const attempts = expiring
    ? replaceAttempt(locked.attempts, {
        ...(current as AttemptRow),
        endedAt: now,
        ending: "lease-expired",
        diagnostic: null,
      })
    : locked.attempts;
  const expiredBy = current?.claimedBy ?? null;
  const failedAttempts = item.failedAttempts + (expiring ? 1 : 0);
  const ended = attempts.filter(
    (a) =>
      a.attempt === item.attempt && expiring && a.ending === "lease-expired",
  );
  if (failedAttempts >= limitOf(item, options.attemptLimit))
    return {
      change: {
        id: item.id,
        state: "given-up",
        attempt: item.attempt,
        leaseEndsAt: null,
        failedAttempts,
        attempts: ended,
      },
      expired: {
        event: readForm(item),
        attempt: item.attempt,
        claimedBy: expiredBy,
        item: "given-up",
        attempts: endingsOf(attempts),
      },
      claimed: null,
    };
  const attempt = item.attempt + 1;
  const leaseEndsAt = now + options.leaseMs;
  return {
    change: {
      id: item.id,
      state: "claimed",
      attempt,
      leaseEndsAt,
      failedAttempts,
      attempts: [
        ...ended,
        {
          attempt,
          claimedAt: now,
          leaseEndsAt,
          endedAt: null,
          ending: null,
          diagnostic: null,
          claimedBy: options.claimer,
        },
      ],
    },
    expired: expiring
      ? {
          event: readForm(item),
          attempt: item.attempt,
          claimedBy: expiredBy,
          item: "waiting",
          attempts: null,
        }
      : null,
    claimed: {
      id: item.id,
      event: readForm(item),
      attempt,
      leaseEndsAt,
      leftMs: options.leaseMs,
    },
  };
}

/** Whether this attempt holds the item now: current, claimed, with a lease that has not run out. */
const holds = (locked: LockedItem, attempt: number): boolean =>
  locked.item.state === "claimed" &&
  locked.item.attempt === attempt &&
  locked.item.leaseEndsAt !== null &&
  locked.item.leaseEndsAt > locked.now;

export type RenewDecision =
  | Readonly<{
      kind: "renewed";
      change: ItemChange;
      leaseEndsAt: number;
      leftMs: number;
    }>
  | Readonly<{ kind: "refused" }>;

export function decideRenew(
  locked: LockedItem | null,
  options: Readonly<{ attempt: number; leaseMs: number }>,
): RenewDecision {
  if (locked === null || !holds(locked, options.attempt))
    return { kind: "refused" };
  const { item, now } = locked;
  const leaseEndsAt = now + options.leaseMs;
  const row = locked.attempts.find(
    (a) => a.attempt === options.attempt,
  ) as AttemptRow;
  return {
    kind: "renewed",
    change: {
      id: item.id,
      state: item.state,
      attempt: item.attempt,
      leaseEndsAt,
      failedAttempts: item.failedAttempts,
      attempts: [{ ...row, leaseEndsAt }],
    },
    leaseEndsAt,
    leftMs: options.leaseMs,
  };
}

export type FinishDecision =
  | Readonly<{
      kind: "finished";
      change: ItemChange;
      /** How the item goes on. */
      item: "waiting" | "completed" | "given-up";
      /** Every attempt's ending, when the item ended. */
      attempts: readonly AttemptEnd[] | null;
    }>
  /** This attempt was already finished: its recorded ending. */
  | Readonly<{
      kind: "already";
      ending: "completed" | "failed";
      diagnostic: string | null;
    }>
  | Readonly<{ kind: "refused" }>;

/**
 * Finishing an attempt. An attempt already finished answers how it ended,
 * whatever happened to the item since, and changes nothing; one that does
 * not hold the item, including one whose lease ran out, is refused. Only
 * `succeeded` completes the item; any other outcome counts as a failed
 * attempt and returns the item to the queue below the limit, unless the
 * taker says the failure is not to be retried, which gives the item up at
 * once.
 */
export function decideFinish(
  locked: LockedItem | null,
  options: Readonly<{
    attempt: number;
    outcome: "succeeded" | "failed";
    diagnostic: string | null;
    /** Whether a failed attempt may be tried again; false gives the item up now. */
    retry: boolean;
    attemptLimit: number;
  }>,
): FinishDecision {
  if (locked === null) return { kind: "refused" };
  const row = locked.attempts.find((a) => a.attempt === options.attempt);
  if (row?.ending === "completed" || row?.ending === "failed")
    return {
      kind: "already",
      ending: row.ending,
      diagnostic: row.diagnostic,
    };
  if (row === undefined || !holds(locked, options.attempt))
    return { kind: "refused" };
  const { item, now } = locked;
  const succeeded = options.outcome === "succeeded";
  const endedRow: AttemptRow = {
    ...row,
    endedAt: now,
    ending: succeeded ? "completed" : "failed",
    diagnostic: succeeded ? null : options.diagnostic,
  };
  const attempts = replaceAttempt(locked.attempts, endedRow);
  const failedAttempts = item.failedAttempts + (succeeded ? 0 : 1);
  const state: "waiting" | "completed" | "given-up" = succeeded
    ? "completed"
    : !options.retry || failedAttempts >= limitOf(item, options.attemptLimit)
      ? "given-up"
      : "waiting";
  return {
    kind: "finished",
    change: {
      id: item.id,
      state,
      attempt: item.attempt,
      leaseEndsAt: null,
      failedAttempts,
      attempts: [endedRow],
    },
    item: state,
    attempts: state === "waiting" ? null : endingsOf(attempts),
  };
}
