// The queue's transitions as values (spec 005, FR-006 to FR-012, CI-002,
// CI-007): claims, expiries, renewals and finishes on a locked item.
import { describe, expect, test } from "bun:test";
import {
  type AttemptRow,
  decideClaim,
  decideFinish,
  decideRenew,
  type ItemRow,
  type LockedItem,
} from "../../src/domain/lease.ts";

const now = 1_000_000;
const leaseMs = 120_000;
const attemptLimit = 3;
const claimer = "claimer-new";

const item = (overrides: Partial<ItemRow> = {}): ItemRow => ({
  id: "item-1",
  seq: 7,
  event: { id: "item-1", type: "session.run" },
  state: "waiting",
  attempt: 0,
  leaseEndsAt: null,
  failedAttempts: 0,
  attemptLimit: null,
  ...overrides,
});

const attempt = (
  n: number,
  overrides: Partial<AttemptRow> = {},
): AttemptRow => ({
  attempt: n,
  claimedAt: now - 10_000,
  leaseEndsAt: now + 60_000,
  endedAt: null,
  ending: null,
  diagnostic: null,
  claimedBy: `claimer-${n}`,
  ...overrides,
});

/** An item claimed by attempt `n` with `failed` failed attempts before it. */
const claimed = (
  n: number,
  failed = n - 1,
  leaseEndsAt = now + 60_000,
): LockedItem => ({
  item: item({
    state: "claimed",
    attempt: n,
    leaseEndsAt,
    failedAttempts: failed,
  }),
  attempts: [
    ...Array.from({ length: n - 1 }, (_, i) =>
      attempt(i + 1, {
        endedAt: now - 20_000,
        ending: "failed",
        diagnostic: "timeout",
      }),
    ),
    attempt(n, { leaseEndsAt }),
  ],
  now,
});

describe("decideClaim", () => {
  test("a waiting item starts attempt 1 with a full lease", () => {
    const d = decideClaim(
      { item: item(), attempts: [], now },
      { leaseMs, attemptLimit, claimer },
    );
    expect(d.claimed).toEqual({
      id: "item-1",
      event: { order: 7, id: "item-1", type: "session.run" },
      attempt: 1,
      leaseEndsAt: now + leaseMs,
      leftMs: leaseMs,
    });
    expect(d.expired).toBeNull();
    expect(d.change).toMatchObject({
      state: "claimed",
      attempt: 1,
      leaseEndsAt: now + leaseMs,
    });
    expect(d.change?.attempts).toEqual([
      {
        attempt: 1,
        claimedAt: now,
        leaseEndsAt: now + leaseMs,
        endedAt: null,
        ending: null,
        diagnostic: null,
        claimedBy: claimer,
      },
    ]);
  });

  test("a claimed item with a valid lease is not claimable", () => {
    expect(decideClaim(claimed(1), { leaseMs, attemptLimit, claimer })).toEqual(
      {
        change: null,
        expired: null,
        claimed: null,
      },
    );
  });

  test("an expired lease ends that attempt as lease-expired, counts it, and the next attempt starts", () => {
    const d = decideClaim(claimed(1, 0, now - 1), {
      leaseMs,
      attemptLimit,
      claimer,
    });
    expect(d.expired).toMatchObject({
      attempt: 1,
      item: "waiting",
      attempts: null,
    });
    expect(d.claimed?.attempt).toBe(2);
    expect(d.change).toMatchObject({
      state: "claimed",
      attempt: 2,
      failedAttempts: 1,
    });
    expect(d.change?.attempts.map((a) => [a.attempt, a.ending])).toEqual([
      [1, "lease-expired"],
      [2, null],
    ]);
  });

  test("the expired attempt keeps who claimed it and names them; only the new attempt has the new claimer (CI-002)", () => {
    const d = decideClaim(claimed(1, 0, now - 1), {
      leaseMs,
      attemptLimit,
      claimer,
    });
    expect(d.expired?.claimedBy).toBe("claimer-1");
    expect(d.change?.attempts.map((a) => [a.attempt, a.claimedBy])).toEqual([
      [1, "claimer-1"],
      [2, claimer],
    ]);
  });

  test("an attempt claimed before claimers were recorded expires with no claimer", () => {
    const old = claimed(1, 0, now - 1);
    const d = decideClaim(
      {
        ...old,
        attempts: old.attempts.map((a) => ({ ...a, claimedBy: null })),
      },
      { leaseMs, attemptLimit, claimer },
    );
    expect(d.expired?.claimedBy).toBeNull();
  });

  test("an expired lease on the last attempt gives the item up and claims nothing", () => {
    const d = decideClaim(claimed(3, 2, now), {
      leaseMs,
      attemptLimit,
      claimer,
    });
    expect(d.claimed).toBeNull();
    expect(d.change).toMatchObject({
      state: "given-up",
      leaseEndsAt: null,
      failedAttempts: 3,
    });
    expect(d.expired).toMatchObject({
      item: "given-up",
      claimedBy: "claimer-3",
    });
    expect(d.expired?.attempts).toEqual([
      {
        attempt: 1,
        ending: "failed",
        diagnostic: "timeout",
        claimedBy: "claimer-1",
      },
      {
        attempt: 2,
        ending: "failed",
        diagnostic: "timeout",
        claimedBy: "claimer-2",
      },
      {
        attempt: 3,
        ending: "lease-expired",
        diagnostic: null,
        claimedBy: "claimer-3",
      },
    ]);
  });

  test("completed and given-up items are never claimed", () => {
    for (const state of ["completed", "given-up"] as const)
      expect(
        decideClaim(
          { item: item({ state }), attempts: [], now },
          { leaseMs, attemptLimit, claimer },
        ).claimed,
      ).toBeNull();
  });
});

describe("decideRenew", () => {
  test("the current attempt renews to a full lease from the database's time", () => {
    const d = decideRenew(claimed(2), { attempt: 2, leaseMs });
    expect(d).toMatchObject({
      kind: "renewed",
      leaseEndsAt: now + leaseMs,
      leftMs: leaseMs,
    });
    if (d.kind === "renewed")
      expect(d.change.attempts).toEqual([
        attempt(2, { leaseEndsAt: now + leaseMs }),
      ]);
  });

  test("another attempt, a lease that ran out, an item not claimed or missing are refused", () => {
    expect(decideRenew(claimed(2), { attempt: 1, leaseMs }).kind).toBe(
      "refused",
    );
    expect(decideRenew(claimed(2, 1, now), { attempt: 2, leaseMs }).kind).toBe(
      "refused",
    );
    expect(
      decideRenew({ item: item(), attempts: [], now }, { attempt: 0, leaseMs })
        .kind,
    ).toBe("refused");
    expect(decideRenew(null, { attempt: 1, leaseMs }).kind).toBe("refused");
  });
});

describe("decideFinish", () => {
  const finish = (
    locked: LockedItem | null,
    n: number,
    outcome: "succeeded" | "failed",
    diagnostic: string | null = outcome === "failed" ? "timeout" : null,
    retry = true,
  ) =>
    decideFinish(locked, {
      attempt: n,
      outcome,
      diagnostic,
      retry,
      attemptLimit,
    });

  test("succeeded completes the item and lists every attempt's ending", () => {
    const d = finish(claimed(2), 2, "succeeded");
    expect(d).toMatchObject({ kind: "finished", item: "completed" });
    if (d.kind !== "finished") return;
    expect(d.change).toMatchObject({
      state: "completed",
      leaseEndsAt: null,
      failedAttempts: 1,
    });
    expect(d.attempts).toEqual([
      {
        attempt: 1,
        ending: "failed",
        diagnostic: "timeout",
        claimedBy: "claimer-1",
      },
      {
        attempt: 2,
        ending: "completed",
        diagnostic: null,
        claimedBy: "claimer-2",
      },
    ]);
  });

  test.each([
    ["session-error"],
    ["timeout"],
    ["container-failed"],
    ["cancelled"],
    ["session-unreachable"],
  ])(
    "a %s result below the limit fails the attempt and the item waits again",
    (diagnostic) => {
      const d = finish(claimed(1), 1, "failed", diagnostic);
      expect(d).toMatchObject({
        kind: "finished",
        item: "waiting",
        attempts: null,
      });
      if (d.kind === "finished") {
        expect(d.change).toMatchObject({
          state: "waiting",
          attempt: 1,
          leaseEndsAt: null,
          failedAttempts: 1,
        });
        expect(d.change.attempts[0]).toMatchObject({
          ending: "failed",
          diagnostic,
          endedAt: now,
        });
      }
    },
  );

  test("a failed result on the last attempt gives the item up: exactly three attempts at the default limit", () => {
    expect(finish(claimed(2), 2, "failed")).toMatchObject({ item: "waiting" });
    const d = finish(claimed(3), 3, "failed");
    expect(d).toMatchObject({ kind: "finished", item: "given-up" });
    if (d.kind === "finished")
      expect(d.attempts?.map((a) => a.attempt)).toEqual([1, 2, 3]);
  });

  test("a failure that is not to be retried gives the item up after that attempt, below the limit", () => {
    const d = finish(claimed(1), 1, "failed", "request-invalid", false);
    expect(d).toMatchObject({ kind: "finished", item: "given-up" });
    if (d.kind !== "finished") return;
    expect(d.change).toMatchObject({
      state: "given-up",
      attempt: 1,
      leaseEndsAt: null,
      failedAttempts: 1,
    });
    expect(d.attempts).toEqual([
      {
        attempt: 1,
        ending: "failed",
        diagnostic: "request-invalid",
        claimedBy: "claimer-1",
      },
    ]);
  });

  test("not retrying changes nothing for a success, which still completes the item", () => {
    expect(finish(claimed(1), 1, "succeeded", null, false)).toMatchObject({
      kind: "finished",
      item: "completed",
    });
  });

  test("an attempt already finished answers its recorded ending, also after a later attempt was claimed", () => {
    const later: LockedItem = {
      ...claimed(2),
      attempts: [
        attempt(1, {
          endedAt: now - 5,
          ending: "failed",
          diagnostic: "timeout",
        }),
        attempt(2),
      ],
    };
    expect(finish(later, 1, "failed")).toEqual({
      kind: "already",
      ending: "failed",
      diagnostic: "timeout",
    });
    const completed: LockedItem = {
      item: item({ state: "completed", attempt: 1 }),
      attempts: [attempt(1, { endedAt: now - 5, ending: "completed" })],
      now,
    };
    expect(finish(completed, 1, "succeeded")).toEqual({
      kind: "already",
      ending: "completed",
      diagnostic: null,
    });
  });

  test("an attempt ended because its lease ran out is refused, never already", () => {
    const expired: LockedItem = {
      ...claimed(2),
      attempts: [
        attempt(1, { endedAt: now - 5, ending: "lease-expired" }),
        attempt(2),
      ],
    };
    expect(finish(expired, 1, "succeeded").kind).toBe("refused");
  });

  test("a lease that ran out with nobody claiming again is refused", () => {
    expect(finish(claimed(1, 0, now), 1, "succeeded").kind).toBe("refused");
  });

  test("an unknown item or attempt is refused", () => {
    expect(finish(null, 1, "succeeded").kind).toBe("refused");
    expect(finish(claimed(1), 2, "succeeded").kind).toBe("refused");
  });
});
