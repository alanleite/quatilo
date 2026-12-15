// Keeping a work item's lease (spec 005, FR-007, FR-023; research R6). The
// deadline is the Runner's own clock just before a claim or renewal plus the
// time left the queue reported, so skew between the machines never moves it
// later; the run stops `renewMs` before it.

export type Lease = Readonly<{ startedAt: number; leftMs: number }>;

/** The local time the lease ends at, at the latest. */
export const leaseDeadline = (lease: Lease): number =>
  lease.startedAt + lease.leftMs;

/** Whether the run may go on: the deadline is more than `renewMs` away. */
export const leaseSafe = (
  deadline: number,
  now: number,
  renewMs: number,
): boolean => now < deadline - renewMs;
