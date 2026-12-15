// The content store's port, types only (docs/architecture/code.md).
import type { ContentRead, ContentWrite } from "./domain/content.ts";

/** Content kept once by hash. */
export type ContentStore = Readonly<{
  /** The content under this hash, checked against it. */
  read: (hash: string) => Promise<ContentRead>;
  /** Stores the content under its hash; never leaves partial content under a hash. */
  write: (bytes: Uint8Array) => Promise<ContentWrite>;
  /** The hashes of the list that are not stored, in the list's order; malformed ones count as not stored. */
  missing: (hashes: readonly string[]) => Promise<readonly string[]>;
}>;

export type TransactionalContentWrite<Tx> = (
  tx: Tx,
  bytes: Uint8Array,
) => Promise<string>;
