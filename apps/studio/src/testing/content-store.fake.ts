// The in-memory, read-only ContentStore; a test puts content as the Runner
// would.
import type { ContentStore } from "../ports.ts";
import type { FakeDatabase } from "./fake-database.ts";

const sha256 = (bytes: Uint8Array): string =>
  `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;

export type FakeContentStore = Readonly<{
  store: ContentStore;
  /** Stores content as the Runner would, and answers its hash. */
  put: (bytes: Uint8Array | string) => string;
  /** Puts bytes under a hash as they are, as a damaged store would. */
  plant: (hash: string, bytes: Uint8Array) => void;
}>;

export function createFakeContentStore(db?: FakeDatabase): FakeContentStore {
  const contents = new Map<string, Uint8Array>();
  return {
    store: {
      hash: sha256,
      async read(hash) {
        const bytes = contents.get(hash) ?? db?.committed().contents.get(hash);
        if (bytes === undefined) return { kind: "missing" };
        return sha256(bytes) === hash
          ? { kind: "found", bytes: new Uint8Array(bytes) }
          : { kind: "mismatch" };
      },
      async missing(hashes) {
        const committed = db?.committed().contents;
        return hashes.filter((h) => !contents.has(h) && !committed?.has(h));
      },
    },
    put(input) {
      const bytes =
        typeof input === "string" ? new TextEncoder().encode(input) : input;
      const hash = sha256(bytes);
      contents.set(hash, bytes);
      return hash;
    },
    plant(hash, bytes) {
      contents.set(hash, bytes);
    },
  };
}
