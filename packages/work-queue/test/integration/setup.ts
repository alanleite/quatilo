import { recreateDatabase } from "../../../../scripts/integration/test-reset.ts";
// Integration helpers: a pool on DATABASE_URL and a fresh Quatilo schema. A
// database that cannot be reached fails the file; no test is skipped.
import postgres, { type Options, type Sql } from "postgres";
import { databaseUrl, describeTarget } from "../../../../scripts/database.ts";

export async function connect(
  options: Options<Record<string, postgres.PostgresType>> = {},
): Promise<Sql> {
  const url = databaseUrl();
  const sql = postgres(url, {
    connect_timeout: 5,
    onnotice: () => {},
    ...options,
  }) as unknown as Sql;
  try {
    await sql`select 1`;
    return sql;
  } catch (error) {
    await sql.end({ timeout: 0 }).catch(() => {});
    const reason = Error.isError(error) ? error.message : String(error);
    throw new Error(
      `Cannot reach the database at ${describeTarget(url)}: ${reason}`,
    );
  }
}

export async function recreate(admin: Sql): Promise<void> {
  await recreateDatabase(admin);
}
