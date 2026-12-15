// The PostgreSQL adapter of the fact store. Its SQL, with the write lock,
// the immutability triggers and the approval check of sql/schema.sql, is the
// logic its integration tests prove against a real database.
import type { Sql, TransactionSql } from "postgres";
import type { FactStore } from "../ports.ts";
import { isLostConnection } from "./postgres-errors.ts";
import { type FactRow, factColumns, fromRow, toRow } from "./postgres-row.ts";

/** The channel that wakes readers. Its payload is always empty. */
export const factsChannel = "quatilo_facts";

export function postgresFactStore(sql: Sql): FactStore<TransactionSql> {
  return {
    async transaction(work) {
      const box = await sql.begin(async (tx) => {
        const { commit, result } = await work(tx);
        // Rolls back without throwing; begin resolves with the box.
        if (!commit) await tx.rollback();
        return { result };
      });
      return box.result;
    },

    async append(tx, facts) {
      const rows = facts.map((fact) => {
        const row = toRow(fact);
        return { ...row, payload: tx.json(row.payload as never) };
      });
      let stored: { id: string; order_number: string }[];
      try {
        stored = await tx<{ id: string; order_number: string }[]>`
          insert into quatilo.facts ${tx(rows)}
          returning id::text as id, order_number`;
      } catch (error) {
        const { code, constraint_name, detail } = error as {
          code?: string;
          constraint_name?: string;
          detail?: string;
        };
        if (code === "23505" && constraint_name === "facts_id_key")
          return {
            ok: false,
            duplicateId:
              /\(id\)=\(([^)]+)\)/.exec(detail ?? "")?.[1] ?? rows[0]?.id ?? "",
          };
        throw error;
      }
      // Delivered only if the transaction commits.
      await tx`select pg_notify(${factsChannel}, '')`;
      // PostgreSQL prints a uuid in lowercase, whatever the input's case.
      const orders = new Map(
        stored.map((row) => [row.id, Number(row.order_number)]),
      );
      return {
        ok: true,
        appended: facts.map((fact) => ({
          id: fact.id,
          order: orders.get(fact.id.toLowerCase()) as number,
        })),
      };
    },

    async lockPosition(tx, reader) {
      await tx`insert into quatilo.reader_positions (reader)
        values (${reader}) on conflict do nothing`;
      const [position] = await tx<{ last_order: string }[]>`
        select last_order from quatilo.reader_positions
        where reader = ${reader} for update`;
      return Number(position?.last_order ?? 0);
    },

    async nextFact(tx, after) {
      const [row] = await tx<FactRow[]>`
        select ${tx.unsafe(factColumns)} from quatilo.facts
        where order_number > ${after}
        order by order_number limit 1`;
      return row ? fromRow(row) : null;
    },

    async ofArtifact(tx, artifact) {
      const rows = await tx<FactRow[]>`
        select ${tx.unsafe(factColumns)} from quatilo.facts
        where artifact = ${artifact} order by order_number`;
      return rows.map(fromRow);
    },

    async ofFlowRun(tx, flowRun) {
      const rows = await tx<FactRow[]>`
        select ${tx.unsafe(factColumns)} from quatilo.facts
        where flow_run = ${flowRun} order by order_number`;
      return rows.map(fromRow);
    },

    async pending(tx, reader, artifact, causes) {
      const rows = await tx<FactRow[]>`
        select ${tx.unsafe(factColumns)} from quatilo.facts
        where (artifact = ${artifact} or caused_by = any(${causes}::uuid[]))
          and order_number > coalesce(
            (select last_order from quatilo.reader_positions where reader = ${reader}), 0)
        order by order_number`;
      return rows.map(fromRow);
    },

    async startAtEnd(reader) {
      const [row] = await sql`
        insert into quatilo.reader_positions (reader, last_order)
        select ${reader}, coalesce(max(order_number), 0) from quatilo.facts
        on conflict (reader) do update set last_order = quatilo.reader_positions.last_order
        returning last_order`;
      return Number(row?.last_order ?? 0);
    },

    async movePosition(tx, reader, order) {
      await tx`update quatilo.reader_positions
        set last_order = ${order} where reader = ${reader}`;
    },

    async isAlive(tx) {
      try {
        await tx`select 1`;
        return true;
      } catch (error) {
        return !isLostConnection(error);
      }
    },

    isConnectionLost: isLostConnection,

    async listen(onWake) {
      const listener = await sql.listen(factsChannel, () => onWake());
      return () => listener.unlisten();
    },
  };
}
