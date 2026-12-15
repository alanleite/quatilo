import { recreateDatabase } from "../../../../scripts/integration/test-reset.ts";
// Integration test helpers. Every file recreates the whole Quatilo schema of
// the database DATABASE_URL names, which `bun run test` starts for the run;
// files run one at a time against it. A database that cannot be reached fails the
// file's setup; no test is skipped (FR-020).
import postgres, { type Options, type Sql } from "postgres";
import { databaseUrl, describeTarget } from "../../../../scripts/database.ts";

export type Pool = Sql;

/** A pool on DATABASE_URL that has answered `select 1`, or an error naming the target. */
export async function connect(
  options: Options<Record<string, postgres.PostgresType>> = {},
): Promise<Pool> {
  const url = databaseUrl();
  const sql = postgres(url, {
    connect_timeout: 5,
    onnotice: () => {},
    ...options,
  }) as unknown as Pool;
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

/** Recreates the Quatilo schema and returns a pool on it. */
export async function freshDatabase(
  options?: Options<Record<string, postgres.PostgresType>>,
): Promise<Pool> {
  const sql = await connect(options);
  await recreateDatabase(sql);
  return sql;
}

/** The columns of a fact row, for direct inserts that bypass the contract. */
export function rawFact(overrides: Record<string, unknown> = {}) {
  return {
    id: crypto.randomUUID(),
    type: "version.approved",
    version: 1,
    time: "2026-12-03T12:00:00Z",
    producer: "studio",
    actor_kind: "person",
    actor_id: "person-ana",
    artifact: "plan-42",
    artifact_version: "flow-run-7/plan/3",
    flow_run: "flow-run-7",
    caused_by: null,
    payload: {
      step: "plan",
      number: 3,
      roles: ["engineering"],
      counts: true,
      snapshot: {},
    },
    ...overrides,
  };
}

/** Inserts facts directly in SQL: the lock trigger runs, no notification is sent. */
export async function insertRaw(
  sql: Pool,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; order: number }> {
  const row = rawFact(overrides);
  const [stored] = await sql<{ id: string; order_number: string }[]>`
    insert into quatilo.facts ${sql({ ...row, payload: sql.json(row.payload as never) })}
    returning id::text as id, order_number`;
  if (!stored) throw new Error("insert returned no row");
  return { id: stored.id, order: Number(stored.order_number) };
}

/** Every stored fact's id and order, in order. */
export async function listFacts(
  sql: Pool,
): Promise<{ id: string; order: number }[]> {
  const rows = await sql<{ id: string; order_number: string }[]>`
    select id::text as id, order_number from quatilo.facts order by order_number`;
  return rows.map((row) => ({ id: row.id, order: Number(row.order_number) }));
}

/** A reader's stored position, or null when it has none. */
export async function positionOf(
  sql: Pool,
  reader: string,
): Promise<number | null> {
  const [row] = await sql<{ last_order: string }[]>`
    select last_order from quatilo.reader_positions where reader = ${reader}`;
  return row ? Number(row.last_order) : null;
}

/** Resolves when `check` returns true; rejects after `timeoutMs`. */
export async function waitUntil(
  check: () => Promise<boolean> | boolean,
  timeoutMs = 5000,
  what = "condition",
): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    if (await check()) return;
    await Bun.sleep(10);
  }
  throw new Error(`timed out after ${timeoutMs} ms waiting for ${what}`);
}

/** The backend pid of the connection `tx` runs on. */
export async function backendPid(sql: Pool): Promise<number> {
  const [row] = await sql<{ pid: number }[]>`select pg_backend_pid() as pid`;
  if (!row) throw new Error("no backend pid");
  return row.pid;
}

/** `wait_event_type` of a backend, or null when it is not waiting. */
export async function waitEventOf(
  sql: Pool,
  pid: number,
): Promise<string | null> {
  const [row] = await sql<{ wait_event_type: string | null }[]>`
    select wait_event_type from pg_stat_activity where pid = ${pid}`;
  return row?.wait_event_type ?? null;
}
