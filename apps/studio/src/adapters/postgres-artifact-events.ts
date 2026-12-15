import type { Sql, TransactionSql } from "postgres";
import type { ArtifactEvent } from "../domain/artifact-events.ts";
import type { ArtifactEvents } from "../ports.ts";

export function createPostgresArtifactEvents(
  sql: Sql,
): ArtifactEvents<TransactionSql> {
  return {
    async executionForWork(tx, artifact, workItem, before) {
      const rows = await tx<{ execution: string }[]>`
        select distinct event->>'executionRun' as execution
        from quatilo.artifact_events
        where artifact = ${artifact} and position < ${before}::bigint
          and event->>'type' = 'execution-step.started'
          and event->>'workItem' = ${workItem}
          and jsonb_typeof(event->'executionRun') = 'string'`;
      return rows.length === 1 ? (rows[0]?.execution ?? null) : null;
    },
    async save(tx, event) {
      const inserted = await tx`
        insert into quatilo.artifact_events (position, artifact, event)
        values (${String(event.position)}::bigint, ${String(event.artifact)}, ${tx.json(event as never)})
        on conflict (position) do nothing returning position`;
      if (
        inserted.length > 0 &&
        ((typeof event.type === "string" && event.type.startsWith("launch.")) ||
          event.type === "execution-rollout.wait-changed" ||
          event.type === "execution-run.stopped" ||
          event.type === "execution-run.resolution-requested" ||
          event.type === "execution-run.resolution-rejected" ||
          event.type === "execution-run.resolved")
      ) {
        const changed = await tx`
          update quatilo.artifacts set revision = revision + 1,
            updated_at = greatest(updated_at, clock_timestamp())
          where id::text = ${String(event.artifact)} returning id`;
        if (changed.length > 0)
          await tx`update quatilo.artifact_collection_revision
            set revision = revision + 1 where singleton = true`;
      }
    },
    async after(artifact, position) {
      const rows = await sql<{ event: ArtifactEvent }[]>`
        select event from quatilo.artifact_events
        where artifact = ${artifact} and position > ${position}::bigint
        order by position`;
      return rows.map((row) => row.event);
    },
  };
}
