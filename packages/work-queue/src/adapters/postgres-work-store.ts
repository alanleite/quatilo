// The PostgreSQL adapter of the work store: row locks with `for update` and
// `for update skip locked`, the database's clock read after the lock is held,
// and the notification of sql/schema.sql. Its integration tests prove the SQL.
import type { Sql, TransactionSql } from "postgres";
import type {
  AttemptEnding,
  AttemptRow,
  ItemRow,
  ItemState,
  LockedItem,
} from "../domain/lease.ts";
import type { WorkStore } from "../ports.ts";
import { isLostConnection } from "./postgres-errors.ts";

/** The channel that wakes takers. Its payload is always empty. */
export const workChannel = "quatilo_work";

type ItemDbRow = {
  seq: string;
  id: string;
  type: string;
  version: number;
  time: string;
  producer: string;
  actor_kind: string;
  actor_id: string;
  artifact: string | null;
  artifact_version: string | null;
  flow_run: string | null;
  caused_by: string | null;
  payload: Record<string, unknown>;
  state: ItemState;
  attempt: number;
  lease_ends_at: number | null;
  failed_attempts: number;
  attempt_limit: number | null;
};

type AttemptDbRow = {
  attempt: number;
  claimed_at: number;
  lease_ends_at: number;
  ended_at: number | null;
  ending: AttemptEnding | null;
  diagnostic: string | null;
  claimed_by: string | null;
};

const ms = (column: string) =>
  `(extract(epoch from ${column}) * 1000)::float8 as ${column}`;

const itemColumns = `seq, id::text as id, type, version,
  to_char(time at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as time,
  producer, actor_kind, actor_id, artifact, artifact_version, flow_run,
  caused_by::text as caused_by, payload, state, attempt, ${ms("lease_ends_at")},
  failed_attempts, attempt_limit`;

const attemptColumns = `attempt, ${ms("claimed_at")}, ${ms("lease_ends_at")},
  ${ms("ended_at")}, ending, diagnostic, claimed_by`;

const toItem = (row: ItemDbRow): ItemRow => ({
  id: row.id,
  seq: Number(row.seq),
  event: {
    id: row.id,
    type: row.type,
    version: row.version,
    time: row.time,
    producer: row.producer,
    actor: { kind: row.actor_kind, id: row.actor_id },
    ...(row.artifact === null ? {} : { artifact: row.artifact }),
    ...(row.artifact_version === null
      ? {}
      : { artifactVersion: row.artifact_version }),
    ...(row.flow_run === null ? {} : { flowRun: row.flow_run }),
    ...(row.caused_by === null ? {} : { causedBy: row.caused_by }),
    payload: row.payload,
  },
  state: row.state,
  attempt: row.attempt,
  leaseEndsAt: row.lease_ends_at,
  failedAttempts: row.failed_attempts,
  attemptLimit: row.attempt_limit,
});

const toAttempt = (row: AttemptDbRow): AttemptRow => ({
  attempt: row.attempt,
  claimedAt: row.claimed_at,
  leaseEndsAt: row.lease_ends_at,
  endedAt: row.ended_at,
  ending: row.ending,
  diagnostic: row.diagnostic,
  claimedBy: row.claimed_by,
});

/** The item's attempts and the database's time, read once the row lock is held. */
async function readLocked(
  tx: TransactionSql,
  row: ItemDbRow | undefined,
): Promise<LockedItem | null> {
  if (row === undefined) return null;
  const attempts = await tx<AttemptDbRow[]>`
    select ${tx.unsafe(attemptColumns)} from quatilo.work_attempts
    where item_id = ${row.id} order by attempt`;
  const [clock] = await tx<{ now: number }[]>`
    select (extract(epoch from clock_timestamp()) * 1000)::float8 as now`;
  return {
    item: toItem(row),
    attempts: attempts.map(toAttempt),
    now: clock?.now ?? 0,
  };
}

const timestamp = (value: number | null) =>
  value === null ? null : new Date(value).toISOString();

export function postgresWorkStore(sql: Sql): WorkStore<TransactionSql> {
  return {
    async transaction(work) {
      const box = await sql.begin(async (tx) => {
        const { commit, result } = await work(tx);
        if (!commit) await tx.rollback();
        return { result };
      });
      return box.result;
    },

    async insert(tx, items, attemptLimit) {
      const rows = items.map((item) => ({
        id: item.id,
        type: item.type,
        version: item.version,
        time: item.time,
        producer: item.producer,
        actor_kind: item.actor.kind,
        actor_id: item.actor.id,
        artifact: item.artifact ?? null,
        artifact_version: item.artifactVersion ?? null,
        flow_run: item.flowRun ?? null,
        caused_by: item.causedBy ?? null,
        payload: tx.json(item.payload as never),
        attempt_limit: attemptLimit,
      }));
      try {
        await tx`insert into quatilo.work_items ${tx(rows)}`;
        return "inserted";
      } catch (error) {
        const { code, constraint_name, detail } = error as {
          code?: string;
          constraint_name?: string;
          detail?: string;
        };
        if (code === "23505" && constraint_name === "work_items_pkey")
          return {
            duplicate:
              /\(id\)=\(([^)]+)\)/.exec(detail ?? "")?.[1] ?? rows[0]?.id ?? "",
          };
        throw error;
      }
    },

    async lockNextClaimable(tx, types) {
      const [row] = await tx<ItemDbRow[]>`
        select ${tx.unsafe(itemColumns)} from quatilo.work_items
        where type = any(${types as string[]})
          and (state = 'waiting'
            or (state = 'claimed' and lease_ends_at <= clock_timestamp()))
        order by seq limit 1
        for update skip locked`;
      return readLocked(tx, row);
    },

    async lockItem(tx, id) {
      const [row] = await tx<ItemDbRow[]>`
        select ${tx.unsafe(itemColumns)} from quatilo.work_items
        where id = ${id} for update`;
      return readLocked(tx, row);
    },

    async save(tx, change) {
      await tx`update quatilo.work_items set
        state = ${change.state}, attempt = ${change.attempt},
        lease_ends_at = ${timestamp(change.leaseEndsAt)},
        failed_attempts = ${change.failedAttempts}
        where id = ${change.id}`;
      for (const a of change.attempts)
        await tx`insert into quatilo.work_attempts
          (item_id, attempt, claimed_at, lease_ends_at, ended_at, ending,
            diagnostic, claimed_by)
          values (${change.id}, ${a.attempt}, ${timestamp(a.claimedAt)},
            ${timestamp(a.leaseEndsAt)}, ${timestamp(a.endedAt)}, ${a.ending},
            ${a.diagnostic}, ${a.claimedBy})
          on conflict (item_id, attempt) do update set
            lease_ends_at = excluded.lease_ends_at, ended_at = excluded.ended_at,
            ending = excluded.ending, diagnostic = excluded.diagnostic`;
    },

    async listen(onWake) {
      const listener = await sql.listen(workChannel, () => onWake());
      return () => listener.unlisten();
    },

    isConnectionLost: isLostConnection,
  };
}
