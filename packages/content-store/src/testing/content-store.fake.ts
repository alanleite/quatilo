// The in-memory content store, which passes the same contract suite as the
// PostgreSQL adapter.
import { isContentHash } from "../domain/content.ts";
import type { ContentStore } from "../ports.ts";

const sha256 = (bytes: Uint8Array): string =>
  `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;

export type FakeContentStore = Readonly<{
  store: ContentStore;
  /** The same store, with every write stopped before it is kept. */
  interrupted: ContentStore;
  /** Puts bytes under a hash as they are, as a damaged store would. */
  plant: (hash: string, bytes: Uint8Array) => void;
  /** Every stored hash, sorted. */
  hashes: () => readonly string[];
}>;

export function createFakeContentStore(): FakeContentStore {
  const contents = new Map<string, Uint8Array>();
  const make = (interrupt: boolean): ContentStore => ({
    async read(hash) {
      const bytes = isContentHash(hash) ? contents.get(hash) : undefined;
      if (bytes === undefined) return { kind: "missing" };
      return sha256(bytes) === hash
        ? { kind: "found", bytes: new Uint8Array(bytes) }
        : { kind: "mismatch" };
    },
    async write(bytes) {
      if (interrupt) return { kind: "failed", reason: "interrupted" };
      const hash = sha256(bytes);
      if (!contents.has(hash)) contents.set(hash, new Uint8Array(bytes));
      return { kind: "written", hash };
    },
    async missing(hashes) {
      return hashes.filter((hash) => !contents.has(hash));
    },
  });
  return {
    store: make(false),
    interrupted: make(true),
    plant: (hash, bytes) => {
      contents.set(hash, new Uint8Array(bytes));
    },
    hashes: () => [...contents.keys()].toSorted(),
  };
}
