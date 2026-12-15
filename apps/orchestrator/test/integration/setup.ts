import { recreateDatabase } from "../../../../scripts/integration/test-reset.ts";
// Shared by the Orchestrator's integration tests: the test database that
// `bun run test` starts, recreated by the superuser of DATABASE_URL, and pools that connect as
// Studio's and the components' database users, as Studio and the
// Orchestrator do.
import { afterAll } from "bun:test";
import postgres, { type Sql } from "postgres";
import { databaseUrl } from "../../../../scripts/database.ts";
import {
  databaseUsers,
  passwordsFrom,
} from "../../../../scripts/db-prepare.ts";

/** The URL of the test database as one of the component users. */
export function urlAs(user: "studio" | "components"): string {
  const url = new URL(databaseUrl());
  url.username = databaseUsers[user];
  url.password = passwordsFrom()[user];
  return url.toString();
}

/** A pool the calling test file closes when it ends; call it at the file's top level. */
export function pool(url: string, max = 4): Sql {
  const sql = postgres(url, { max, connect_timeout: 5, onnotice: () => {} });
  afterAll(() => sql.end({ timeout: 5 }));
  return sql;
}

/** The superuser's pool, which only sets up and inspects. */
export const admin = () => pool(databaseUrl(), 2);

/** Drops and creates the quatilo schema with a short-lived superuser connection. */
export async function recreate(): Promise<void> {
  const sql = postgres(databaseUrl(), { max: 1, onnotice: () => {} });
  try {
    await recreateDatabase(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}
