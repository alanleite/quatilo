import type { Sql } from "postgres";
import { postgresFactStore } from "../../packages/fact-log/src/index.ts";

export async function artifactFacts(sql: Sql, artifact: string) {
  const store = postgresFactStore(sql);
  return store.transaction(async (tx) => ({
    commit: false,
    result: await store.ofArtifact(tx, artifact),
  }));
}
