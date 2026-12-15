// The in-memory ContentStore: content kept by its SHA-256 hash. `put` stands
// for the Runner, which writes it.
import type { ContentStore } from "../ports.ts";

export type FakeContentStore = ContentStore &
  Readonly<{ put: (bytes: Uint8Array) => Promise<string> }>;

async function hashOf(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return `sha256:${[...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")}`;
}

export function createFakeContentStore(): FakeContentStore {
  const contents = new Map<string, Uint8Array>();
  return {
    async read(hash) {
      const bytes = contents.get(hash);
      return bytes === undefined
        ? { kind: "missing" }
        : { kind: "found", bytes };
    },
    async put(bytes) {
      const hash = await hashOf(bytes);
      contents.set(hash, bytes);
      return hash;
    },
  };
}
