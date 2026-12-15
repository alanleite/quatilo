// Name locks in memory: one machine shared by several processes, each with
// its own NameLocks; a test ends a process, which frees what it held, and
// makes a lock unusable.
import type { NameLocks } from "../ports.ts";

export type FakeNameLocks = Readonly<{
  /** The locks of a new process on the same machine. */
  process: () => Readonly<{ locks: NameLocks; kill: () => Promise<void> }>;
  /** Makes this name's lock unusable, as a link or another user's file would. */
  breakLock: (name: string) => void;
}>;

export function createFakeNameLocks(): FakeNameLocks {
  const holders = new Map<string, number>();
  const broken = new Set<string>();
  let processes = 0;
  return {
    process: () => {
      processes += 1;
      const me = processes;
      return {
        locks: {
          hold: async (name) => {
            if (broken.has(name)) return "failed";
            const holder = holders.get(name);
            if (holder !== undefined && holder !== me) return "taken";
            holders.set(name, me);
            return "held";
          },
        },
        kill: async () => {
          for (const [name, holder] of [...holders])
            if (holder === me) holders.delete(name);
        },
      };
    },
    breakLock: (name) => {
      broken.add(name);
    },
  };
}
