// Studio reads content from the content store the Runner writes
// (`@quatilo/content-store`; specs/007-studio/research.md R8).
import { createPostgresContentStore } from "@quatilo/content-store";
import type { Sql } from "postgres";
import type { ContentStore } from "../ports.ts";

export function createPostgresContent(sql: Sql): ContentStore {
  const store = createPostgresContentStore(sql);
  return {
    hash: (bytes) =>
      `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`,
    read: store.read,
    missing: store.missing,
  };
}
