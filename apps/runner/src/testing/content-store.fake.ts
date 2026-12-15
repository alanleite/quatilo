// Content by hash in memory. A test can plant content under a name that does
// not match it, interrupt writes before their rename, or make the store fail.
import type { ContentStore } from "../ports.ts";

export const sha256 = (bytes: Uint8Array): string =>
  `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;

export type FakeContentStore = Readonly<{
  store: ContentStore;
  /** Puts bytes under a hash's name as they are, as a damaged disk would. */
  plant: (hash: string, bytes: Uint8Array) => void;
  /** The same store, with every write stopped before its rename, as a crash would. */
  interrupted: ContentStore;
  /** Every later read and write fails. */
  fail: () => void;
  /** The names the store holds. */
  names: () => readonly string[];
  writes: () => number;
}>;

export function createFakeContentStore(): FakeContentStore {
  const files = new Map<string, Uint8Array>();
  let failing = false;
  let writeCount = 0;
  const read: ContentStore["read"] = async (hash) => {
    if (failing) return { kind: "failed", reason: "store failing" };
    const bytes = files.get(hash);
    if (bytes === undefined) return { kind: "missing" };
    if (sha256(bytes) !== hash) return { kind: "mismatch" };
    return { kind: "found", bytes: bytes.slice() };
  };
  return {
    store: {
      read,
      write: async (bytes) => {
        writeCount += 1;
        if (failing) return { kind: "failed", reason: "store failing" };
        const hash = sha256(bytes);
        if (!files.has(hash)) files.set(hash, bytes.slice());
        return { kind: "written", hash };
      },
    },
    interrupted: {
      read,
      write: async () => {
        writeCount += 1;
        return { kind: "failed", reason: "interrupted before the rename" };
      },
    },
    plant: (hash, bytes) => {
      files.set(hash, bytes.slice());
    },
    fail: () => {
      failing = true;
    },
    names: () => [...files.keys()].map((h) => h.slice("sha256:".length)),
    writes: () => writeCount,
  };
}
