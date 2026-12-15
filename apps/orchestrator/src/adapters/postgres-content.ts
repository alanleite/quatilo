// The Orchestrator reads the outcome file from the content store the Runner
// writes (`@quatilo/content-store`).
import { createPostgresContentStore } from "@quatilo/content-store";
import type { Sql } from "postgres";
import type { ContentStore } from "../ports.ts";

export function createPostgresContent(sql: Sql): ContentStore {
  const store = createPostgresContentStore(sql);
  return { read: store.read };
}
