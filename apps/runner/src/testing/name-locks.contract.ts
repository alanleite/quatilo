// The contract every NameLocks passes: lock files on the machine and the fake
// (spec 006, FR-004).
import { describe, expect, test } from "bun:test";
import type { NameLocks } from "../ports.ts";

export type NameLocksHarness = Readonly<{
  /** The locks of a new process on the same machine; `kill` ends it as SIGKILL would. */
  process: () => Promise<
    Readonly<{ locks: NameLocks; kill: () => Promise<void> }>
  >;
  /** A name unique to this test. */
  name: () => string;
  /** Makes this name's lock unusable: a link in place of the lock file, or the fake's equivalent. */
  breakLock: (name: string) => Promise<void>;
}>;

export function nameLocksSuite(
  label: string,
  setup: () => Promise<NameLocksHarness>,
) {
  describe(`name locks contract: ${label}`, () => {
    test("a name held by one process is taken for another, and another name is free", async () => {
      const h = await setup();
      const name = h.name();
      const first = await h.process();
      const second = await h.process();
      expect(await first.locks.hold(name)).toBe("held");
      expect(await first.locks.hold(name)).toBe("held");
      expect(await second.locks.hold(name)).toBe("taken");
      expect(await second.locks.hold(h.name())).toBe("held");
      await first.kill();
      await second.kill();
    }, 30_000);

    test("a process that ends, however it ends, frees its name", async () => {
      const h = await setup();
      const name = h.name();
      const first = await h.process();
      expect(await first.locks.hold(name)).toBe("held");
      await first.kill();
      const second = await h.process();
      expect(await second.locks.hold(name)).toBe("held");
      await second.kill();
    }, 30_000);

    test("a lock that cannot be used fails, never counts as held", async () => {
      const h = await setup();
      const name = h.name();
      await h.breakLock(name);
      const one = await h.process();
      expect(await one.locks.hold(name)).toBe("failed");
      await one.kill();
    }, 30_000);
  });
}
