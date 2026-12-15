import type { StoredFact } from "../domain/reader.ts";

// Mapping between events (the envelope of packages/contracts) and rows of
// quatilo.facts (data-model.md, "Event to row and back").

/** The columns written for one fact; `order_number` is assigned by the database. */
export type FactInsertRow = {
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
  payload: unknown;
};

/** A row as `selectFactColumns` reads it. */
export type FactRow = Omit<FactInsertRow, "payload"> & {
  /** postgres.js returns `bigint` as a string. */
  order_number: string;
  payload: unknown;
};

/**
 * The columns of quatilo.facts in the read form: `time` as an ISO 8601 UTC
 * instant with microseconds, which the contract's read form accepts.
 */
export const factColumns = `order_number, id::text as id, type, version,
  to_char(time at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as time,
  producer, actor_kind, actor_id, artifact, artifact_version, flow_run,
  caused_by::text as caused_by, payload`;

/** A written-form event, already validated by the contract, as a row. */
export function toRow(event: Readonly<Record<string, unknown>>): FactInsertRow {
  const actor = event.actor as { kind: string; id: string };
  const optional = (key: string) =>
    event[key] === undefined ? null : (event[key] as string);
  return {
    id: event.id as string,
    type: event.type as string,
    version: event.version as number,
    time: event.time as string,
    producer: event.producer as string,
    actor_kind: actor.kind,
    actor_id: actor.id,
    artifact: optional("artifact"),
    artifact_version: optional("artifactVersion"),
    flow_run: optional("flowRun"),
    caused_by: optional("causedBy"),
    payload: event.payload,
  };
}

/** A stored row as a read-form event, for the contract's `readEvent`. */
export function fromRow(row: FactRow): StoredFact {
  const event: Record<string, unknown> & { order: number } = {
    order: Number(row.order_number),
    id: row.id,
    type: row.type,
    version: row.version,
    time: row.time,
    producer: row.producer,
    actor: { kind: row.actor_kind, id: row.actor_id },
  };
  if (row.artifact !== null) event.artifact = row.artifact;
  if (row.artifact_version !== null)
    event.artifactVersion = row.artifact_version;
  if (row.flow_run !== null) event.flowRun = row.flow_run;
  if (row.caused_by !== null) event.causedBy = row.caused_by;
  event.payload = row.payload;
  return event;
}
