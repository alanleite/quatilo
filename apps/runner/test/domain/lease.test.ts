import { describe, expect, test } from "bun:test";
import { leaseDeadline, leaseSafe } from "../../src/domain/lease.ts";

describe("the lease (research R6)", () => {
  test("the deadline is the local time before the claim plus the time left", () => {
    expect(leaseDeadline({ startedAt: 1000, leftMs: 120_000 })).toBe(121_000);
  });

  test("the lease is safe until renewMs before its deadline", () => {
    expect(leaseSafe(121_000, 90_999, 30_000)).toBe(true);
    expect(leaseSafe(121_000, 91_000, 30_000)).toBe(false);
  });
});
