// The public entry of @quatilo/content-store. A component composes it with
// its own pool: createPostgresContentStore(sql).
export {
  createPostgresContentStore,
  writeContentInTransaction,
} from "./adapters/postgres-content-store.ts";
export {
  type ContentRead,
  type ContentWrite,
  isContentHash,
} from "./domain/content.ts";
export type { ContentStore, TransactionalContentWrite } from "./ports.ts";
