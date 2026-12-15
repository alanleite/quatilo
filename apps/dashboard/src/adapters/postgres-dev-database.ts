// The development database through postgres.js, read only: every session
// starts with default_transaction_read_only on and short timeouts, and every
// statement is a single SELECT outside an explicit transaction, so no lock
// outlives its statement.
import postgres, { type Sql } from "postgres";
import { problemOf } from "../domain/problem.ts";
import {
  type AttemptRow,
  type ContentRow,
  contentLimit,
  type FactRow,
  failed,
  ok,
  quatiloTables,
  queueItemLimit,
  type Read,
  type RunFactsRow,
  type TableNames,
  type WorkItemRow,
} from "../domain/rows.ts";
import {
  type ArtifactSummary,
  artifactDetailLimit,
  artifactListLimit,
} from "../domain/artifacts.ts";
import {
  decisionLimit,
  type ExecutionFactRow,
  type ExecutionRow,
  executionFactLimit,
  executionFactTypes,
  executionListLimit,
  type LaunchRow,
  launchFactLimit,
  launchListLimit,
} from "../domain/launches.ts";
import {
  likePattern,
  orderColumnsOf,
  searchPlanOf,
  sortColumnsOf,
  type TableColumn,
  type TableInfo,
  tablePageLimit,
} from "../domain/tables.ts";
import type { DevDatabase } from "../ports.ts";

/** A small pool whose sessions cannot write and give up quickly. */
export function readOnlyConnection(url: string): Sql {
  return postgres(url, {
    max: 3,
    idle_timeout: 20,
    connect_timeout: 3,
    onnotice: () => {},
    connection: {
      application_name: "quatilo-dashboard",
      default_transaction_read_only: true,
      statement_timeout: 3000,
      lock_timeout: 500,
      idle_in_transaction_session_timeout: 5000,
    },
  });
}

const iso = (value: unknown): string =>
  typeof value === "object" && value !== null && "toISOString" in value
    ? (value as Date).toISOString()
    : String(value);
const isoOrNull = (value: unknown): string | null =>
  value === null || value === undefined ? null : iso(value);
const textOrNull = (value: unknown): string | null =>
  value === null || value === undefined ? null : String(value);

const attempt = async <T>(read: () => Promise<T>): Promise<Read<T>> => {
  try {
    return ok(await read());
  } catch (error) {
    const { code, message } = error as { code?: unknown; message?: unknown };
    return failed(
      problemOf(
        typeof code === "string" ? code : null,
        typeof message === "string" ? message : String(error),
      ),
    );
  }
};

type Row = Record<string, unknown>;

const factRow = (row: Row): FactRow => ({
  order: String(row.order_number),
  id: String(row.id),
  type: String(row.type),
  version: Number(row.version),
  time: iso(row.time),
  producer: String(row.producer),
  actorKind: String(row.actor_kind),
  actorId: String(row.actor_id),
  artifact: textOrNull(row.artifact),
  artifactVersion: textOrNull(row.artifact_version),
  flowRun: textOrNull(row.flow_run),
  causedBy: textOrNull(row.caused_by),
  payload: row.payload,
});

const itemRow = (row: Row): WorkItemRow => ({
  seq: String(row.seq),
  id: String(row.id),
  type: String(row.type),
  producer: String(row.producer),
  actorId: String(row.actor_id),
  artifact: textOrNull(row.artifact),
  flowRun: textOrNull(row.flow_run),
  causedBy: textOrNull(row.caused_by),
  payload: row.payload,
  enqueuedAt: iso(row.enqueued_at),
  state: String(row.state),
  attempt: Number(row.attempt),
  failedAttempts: Number(row.failed_attempts),
  leaseEndsAt: isoOrNull(row.lease_ends_at),
  flowOrdinal: Number(row.flow_ordinal),
});

const attemptRow = (row: Row): AttemptRow => ({
  itemId: String(row.item_id),
  attempt: Number(row.attempt),
  claimedAt: iso(row.claimed_at),
  leaseEndsAt: iso(row.lease_ends_at),
  endedAt: isoOrNull(row.ended_at),
  ending: textOrNull(row.ending),
  diagnostic: textOrNull(row.diagnostic),
  extra:
    row.extra !== null && typeof row.extra === "object"
      ? (row.extra as Record<string, unknown>)
      : {},
});

const runFactsRow = (row: Row): RunFactsRow => ({
  itemId: String(row.item_id),
  attempt: Number(row.attempt),
  place: textOrNull(row.place),
  actor: textOrNull(row.actor),
  ended: row.ended ?? null,
  evidence: textOrNull(row.evidence),
  problems: row.problems ?? null,
  fallback: row.fallback ?? null,
  steps: Array.isArray(row.steps)
    ? (row.steps as Row[]).map((step) => ({
        type: String(step.type),
        time: iso(new Date(String(step.time))),
      }))
    : [],
});

/** An identifier quoted for SQL text; names come from the catalog. */
const ident = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** A value as JSON can carry it: times as ISO text, bytes as their size. */
const cell = (value: unknown): unknown => {
  if (typeof value === "bigint") return String(value);
  if (ArrayBuffer.isView(value)) return value.byteLength;
  if (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { toISOString?: unknown }).toISOString === "function"
  )
    return iso(value);
  return value;
};

const numberOrNull = (value: unknown): number | null =>
  value === null || value === undefined ? null : Number(value);

const summaryRow = (row: Row): ArtifactSummary => ({
  id: String(row.id),
  title: textOrNull(row.title),
  createdBy: String(row.created_by),
  createdAt: iso(row.created_at),
  updatedAt: isoOrNull(row.updated_at),
  archivedAt: isoOrNull(row.archived_at),
  archivedBy: textOrNull(row.archived_by),
  selectionRevision: Number(row.selection_revision ?? 0),
  currentFlowRun: textOrNull(row.current_flow_run),
  flowName: textOrNull(row.flow_name),
  flowRunState: textOrNull(row.flow_state),
  stepName: textOrNull(row.step_name),
  stepState: textOrNull(row.step_state),
  flowRuns: Number(row.flow_runs ?? 0),
  files: Number(row.files ?? 0),
  considered: Number(row.considered ?? 0),
  libraryBytes: Number(row.library_bytes ?? 0),
  comments: Number(row.comments ?? 0),
});

const contentRow = (row: Row): ContentRow => ({
  hash: String(row.hash),
  size: Number(row.size),
  maybeText: row.maybe_text === true,
  firstSeen: isoOrNull(row.first_seen),
  path: textOrNull(row.path),
});

/**
 * The dashboard's reads on `schema`. `tables` names each table inside it; a
 * test points one at a table that does not exist.
 */
export function postgresDevDatabase(
  sql: Sql,
  options: Readonly<{ schema?: string; tables?: Partial<TableNames> }> = {},
): DevDatabase {
  const schema = options.schema ?? "quatilo";
  const names = { ...quatiloTables, ...options.tables };
  const table = (key: keyof TableNames) => sql(`${schema}.${names[key]}`);

  const part = async (read: () => Promise<Row[]>) => {
    const result = await attempt(read);
    return result.ok
      ? String(result.data[0]?.v ?? "")
      : `!${result.problem.kind}`;
  };

  /**
   * Artifact titles by id, best effort: an empty map when Studio's table
   * cannot be read, such as under a user without its grant.
   */
  const titlesOf = async (ids: readonly string[]) => {
    const read = await attempt(
      () => sql<Row[]>`
        select id::text, title from ${table("artifacts")}
        where id::text = any(${[...new Set(ids)]}::text[])`,
    );
    return new Map(
      read.ok
        ? read.data.map((row) => [String(row.id), textOrNull(row.title)])
        : [],
    );
  };

  return {
    stamp: async () =>
      (
        await Promise.all([
          part(
            () => sql<Row[]>`
              select coalesce(max(order_number), 0)::text || '/' || count(*) as v
              from ${table("facts")}`,
          ),
          part(
            () => sql<Row[]>`
              select md5(coalesce(string_agg(
                concat_ws(',', seq, state, attempt, failed_attempts, lease_ends_at),
                ';' order by seq), '')) as v
              from ${table("workItems")}`,
          ),
          part(
            () => sql<Row[]>`
              select md5(coalesce(string_agg(
                concat_ws(',', item_id, attempt, lease_ends_at, ended_at, ending),
                ';' order by item_id, attempt), '')) as v
              from ${table("workAttempts")}`,
          ),
          part(
            () => sql<Row[]>`
              select count(*) || '/' || coalesce(sum(size), 0) as v
              from ${table("contents")}`,
          ),
          part(
            () => sql<Row[]>`
              select md5(coalesce(string_agg(reader || ',' || last_order, ';'
                order by reader collate "C"), '')) as v
              from ${table("readerPositions")}`,
          ),
          part(
            () => sql<Row[]>`
              select concat_ws('/',
                (select count(*) || ':' || coalesce(sum(revision), 0) from ${table("artifacts")}),
                (select coalesce(max(seq), 0) from ${table("artifactFileActions")}),
                (select count(*) filter (where considered) from ${table("artifactFiles")}),
                (select coalesce(max(seq), 0) || ':' || count(*) from ${table("comments")}),
                (select coalesce(max(seq), 0) from ${table("reactions")}),
                (select md5(coalesce(string_agg(concat_ws(',', flow_run, step_index, state, current_version), ';'
                  order by flow_run, step_index), '')) from ${table("steps")})) as v`,
          ),
          part(
            () => sql<Row[]>`
              select concat_ws('/',
                (select md5(coalesce(string_agg(concat_ws(',', id, state, revision), ';'
                  order by id), '')) from ${table("executionRuns")}),
                (select md5(coalesce(string_agg(concat_ws(',', id, stage, due_at), ';'
                  order by id), '')) from ${table("managedLaunches")}),
                (select coalesce(max(sequence), 0) from ${table("launchFacts")})) as v`,
          ),
        ])
      ).join("|"),

    status: () =>
      attempt(async () => {
        const [row] = await sql<Row[]>`
          select clock_timestamp() as now,
                 current_setting('transaction_read_only') as read_only,
                 current_setting('server_version') as version`;
        return {
          now: iso(row?.now),
          readOnly: row?.read_only === "on",
          version: String(row?.version),
        };
      }),

    facts: (filter) =>
      attempt(async () => {
        const [totals] = await sql<Row[]>`
          select count(*)::int as total, max(order_number)::text as last_order
          from ${table("facts")}`;
        const facets = await sql<Row[]>`
          select type, producer, count(*)::int as count
          from ${table("facts")}
          group by type, producer
          order by type collate "C", producer collate "C"`;
        const rows = await sql<Row[]>`
          select order_number, id::text, type, version, time, producer,
                 actor_kind, actor_id, artifact, artifact_version, flow_run,
                 caused_by::text, payload
          from ${table("facts")}
          where (${filter.type}::text is null or type = ${filter.type})
            and (${filter.producer}::text is null or producer = ${filter.producer})
          order by order_number desc
          limit ${filter.limit}`;
        return {
          total: Number(totals?.total ?? 0),
          lastOrder: textOrNull(totals?.last_order),
          facets: facets.map((row) => ({
            type: String(row.type),
            producer: String(row.producer),
            count: Number(row.count),
          })),
          rows: rows.map(factRow),
        };
      }),

    queue: () =>
      attempt(async () => {
        const states = await sql<Row[]>`
          select state, count(*)::int as count
          from ${table("workItems")}
          group by state
          order by state collate "C"`;
        const items = await sql<Row[]>`
          select * from (
            select seq, id::text, type, producer, actor_id, artifact,
                   flow_run, caused_by::text, payload, enqueued_at, state,
                   attempt, failed_attempts, lease_ends_at,
                   row_number() over (
                     partition by flow_run, payload->'session'->>'skill'
                     order by seq) as flow_ordinal
            from ${table("workItems")}
          ) numbered
          order by seq desc
          limit ${queueItemLimit}`;
        const ids = items.map((item) => String(item.id));
        const attempts = await sql<Row[]>`
          select item_id::text, attempt, claimed_at, lease_ends_at, ended_at,
                 ending, diagnostic,
                 jsonb_strip_nulls(to_jsonb(a) - array['item_id', 'attempt',
                   'claimed_at', 'lease_ends_at', 'ended_at', 'ending',
                   'diagnostic']) as extra
          from ${table("workAttempts")} a
          where item_id = any(${ids}::uuid[])
          order by item_id, attempt`;
        const runFacts = await attempt(async () => {
          const rows = await sql<Row[]>`
            select caused_by::text as item_id,
                   (payload->>'attempt')::int as attempt,
                   (array_agg(payload->>'place' order by order_number desc)
                      filter (where type = 'run.place-taken'))[1] as place,
                   (array_agg(actor_kind || ':' || actor_id order by order_number)
                      filter (where type <> 'run.attempt-ended'))[1] as actor,
                   (array_agg(payload order by order_number desc)
                      filter (where type = 'run.attempt-ended'))[1] as ended,
                   (array_agg(payload->>'evidence' order by order_number desc)
                      filter (where type = 'run.evidence-stored'))[1] as evidence,
                   (array_agg(payload->'problems' order by order_number desc)
                      filter (where type = 'run.refused'))[1] as problems,
                   (array_agg(payload order by order_number desc)
                      filter (where type = 'run.model-fallback'))[1] as fallback,
                   jsonb_agg(jsonb_build_object('type', type, 'time', time)
                     order by order_number) as steps
            from ${table("facts")}
            where caused_by = any(${ids}::uuid[])
              and jsonb_typeof(payload) = 'object'
              and payload->>'attempt' ~ '^[0-9]{1,9}$'
            group by caused_by, (payload->>'attempt')::int
            order by caused_by, (payload->>'attempt')::int`;
          return rows.map(runFactsRow);
        });
        return {
          states: states.map((row) => ({
            state: String(row.state),
            count: Number(row.count),
          })),
          items: items.map(itemRow),
          attempts: attempts.map(attemptRow),
          runFacts,
        };
      }),

    contents: () =>
      attempt(async () => {
        const [totals] = await sql<Row[]>`
          select count(*)::int as total, coalesce(sum(size), 0)::float8 as bytes
          from ${table("contents")}`;
        const cited = await attempt(
          () => sql<Row[]>`
            select c.hash, c.size::float8 as size,
                   position('\\x00'::bytea in substring(c.bytes from 1 for 8192)) = 0 as maybe_text,
                   s.first_seen, s.path
            from ${table("contents")} c
            left join lateral (
              select min(x.time) as first_seen,
                     (array_agg(x.path order by x.time) filter (where x.path is not null))[1] as path
              from (
                select f.time,
                       jsonb_path_query_first(f.payload, '$.** ? (@.hash == $h).path',
                         jsonb_build_object('h', c.hash)) #>> '{}' as path
                from ${table("facts")} f
                where strpos(f.payload::text, c.hash) > 0
                union all
                select w.enqueued_at,
                       jsonb_path_query_first(w.payload, '$.** ? (@.hash == $h).path',
                         jsonb_build_object('h', c.hash)) #>> '{}'
                from ${table("workItems")} w
                where strpos(w.payload::text, c.hash) > 0
              ) x
            ) s on true
            order by s.first_seen desc nulls last, c.hash collate "C"
            limit ${contentLimit}`,
        );
        const rows = cited.ok
          ? cited.data
          : await sql<Row[]>`
              select hash, size::float8 as size,
                     position('\\x00'::bytea in substring(bytes from 1 for 8192)) = 0 as maybe_text,
                     null as first_seen, null as path
              from ${table("contents")}
              order by hash collate "C"
              limit ${contentLimit}`;
        return {
          total: Number(totals?.total ?? 0),
          bytes: Number(totals?.bytes ?? 0),
          rows: rows.map(contentRow),
          citations: cited.ok ? null : cited.problem,
        };
      }),

    content: (hash, maxBytes) =>
      attempt(async () => {
        const [row] = await sql<Row[]>`
          select size::float8 as size, substring(bytes from 1 for ${maxBytes}) as head
          from ${table("contents")}
          where hash = ${hash}`;
        if (row === undefined) return null;
        return {
          size: Number(row.size),
          head: new Uint8Array(row.head as Uint8Array),
        };
      }),

    readers: () =>
      attempt(async () => {
        const rows = await sql<Row[]>`
          select reader, last_order::text
          from ${table("readerPositions")}
          order by reader collate "C"`;
        return rows.map((row) => ({
          reader: String(row.reader),
          lastOrder: String(row.last_order),
        }));
      }),

    artifacts: () =>
      attempt(async () => {
        const [totals] = await sql<Row[]>`
          select count(*)::int as total,
                 count(*) filter (where archived_at is not null)::int as archived
          from ${table("artifacts")}`;
        const rows = await sql<Row[]>`
          select a.id::text, a.title, a.created_by, a.created_at, a.updated_at,
                 a.archived_at, a.archived_by, a.selection_revision,
                 a.current_flow_run::text,
                 fr.flow->>'name' as flow_name, fr.state as flow_state,
                 fr.flow->'steps'->fr.current_step->>'name' as step_name,
                 s.state as step_state,
                 (select count(*) from ${table("flowRuns")} f where f.artifact = a.id)::int as flow_runs,
                 lib.files, lib.considered, lib.library_bytes,
                 (select count(*) from ${table("comments")} c
                    join ${table("flowRuns")} f on f.id = c.flow_run
                    where f.artifact = a.id)::int as comments
          from ${table("artifacts")} a
          left join lateral (
            select * from ${table("flowRuns")} f where f.artifact = a.id
            order by f.ordinal desc limit 1) fr on true
          left join ${table("steps")} s
            on s.flow_run = fr.id and s.step_index = fr.current_step
          left join lateral (
            select count(*)::int as files,
                   count(*) filter (where considered)::int as considered,
                   coalesce(sum(size), 0)::float8 as library_bytes
            from ${table("artifactFiles")} l where l.artifact = a.id) lib on true
          order by coalesce(a.updated_at, a.created_at) desc, a.id
          limit ${artifactListLimit}`;
        return {
          total: Number(totals?.total ?? 0),
          archived: Number(totals?.archived ?? 0),
          rows: rows.map(summaryRow),
        };
      }),

    artifact: (id) =>
      attempt(async () => {
        const [found] = await sql<Row[]>`
          select a.id::text, a.title, a.created_by, a.created_at, a.updated_at,
                 a.archived_at, a.archived_by, a.selection_revision,
                 a.current_flow_run::text,
                 fr.flow->>'name' as flow_name, fr.state as flow_state,
                 fr.flow->'steps'->fr.current_step->>'name' as step_name,
                 s.state as step_state,
                 (select count(*) from ${table("flowRuns")} f where f.artifact = a.id)::int as flow_runs,
                 lib.files, lib.considered, lib.library_bytes,
                 (select count(*) from ${table("comments")} c
                    join ${table("flowRuns")} f on f.id = c.flow_run
                    where f.artifact = a.id)::int as comments
          from ${table("artifacts")} a
          left join lateral (
            select * from ${table("flowRuns")} f where f.artifact = a.id
            order by f.ordinal desc limit 1) fr on true
          left join ${table("steps")} s
            on s.flow_run = fr.id and s.step_index = fr.current_step
          left join lateral (
            select count(*)::int as files,
                   count(*) filter (where considered)::int as considered,
                   coalesce(sum(size), 0)::float8 as library_bytes
            from ${table("artifactFiles")} l where l.artifact = a.id) lib on true
          where a.id = ${id}::uuid`;
        if (found === undefined) return null;
        const runs = await sql<Row[]>`
          select id::text, ordinal, flow, state, current_step, started_by,
                 started_at, finished_at
          from ${table("flowRuns")} where artifact = ${id}::uuid
          order by ordinal`;
        const runIds = runs.map((run) => String(run.id));
        const steps = await sql<Row[]>`
          select flow_run::text, step_index, state, current_version
          from ${table("steps")} where flow_run = any(${runIds}::uuid[])
          order by flow_run, step_index`;
        const versions = await sql<Row[]>`
          select flow_run::text, step_index, number, round::text, recorded_at, ran
          from ${table("versions")} where flow_run = any(${runIds}::uuid[])
          order by flow_run, step_index, number`;
        const files = await sql<Row[]>`
          select flow_run::text, step_index, number, path, hash, size::float8 as size
          from ${table("versionFiles")} where flow_run = any(${runIds}::uuid[])
          order by flow_run, step_index, number, path collate "C"`;
        const fields = await sql<Row[]>`
          select flow_run::text, step_index, number, name, position, component, value
          from ${table("versionFields")} where flow_run = any(${runIds}::uuid[])
          order by flow_run, step_index, number, position`;
        const comments = await sql<Row[]>`
          select seq::text, flow_run::text, step_index, number, field, person,
                 text, created_at, anchor
          from ${table("comments")} where flow_run = any(${runIds}::uuid[])
          order by seq desc limit ${artifactDetailLimit}`;
        const reactions = await sql<Row[]>`
          select seq::text, flow_run::text, step_index, number, person, kind,
                 roles, counts, selection_revision, created_at
          from ${table("reactions")} where flow_run = any(${runIds}::uuid[])
          order by seq desc limit ${artifactDetailLimit}`;
        const library = await sql<Row[]>`
          select id::text, hash, name, media_type, size::float8 as size, considered
          from ${table("artifactFiles")} where artifact = ${id}::uuid
          order by name collate "C", id`;
        const actions = await sql<Row[]>`
          select seq::text, file::text, person, round::text, action, created_at,
                 flow_run::text, step_index, version
          from ${table("artifactFileActions")} where artifact = ${id}::uuid
          order by seq desc limit ${artifactDetailLimit}`;
        const at = (row: Row) => ({
          flowRun: String(row.flow_run),
          stepIndex: Number(row.step_index),
          number: Number(row.number),
        });
        return {
          artifact: summaryRow(found),
          flowRuns: runs.map((run) => ({
            id: String(run.id),
            ordinal: Number(run.ordinal),
            flow: run.flow,
            state: String(run.state),
            currentStep: Number(run.current_step),
            startedBy: String(run.started_by),
            startedAt: iso(run.started_at),
            finishedAt: isoOrNull(run.finished_at),
          })),
          steps: steps.map((step) => ({
            flowRun: String(step.flow_run),
            stepIndex: Number(step.step_index),
            state: String(step.state),
            currentVersion: numberOrNull(step.current_version),
          })),
          versions: versions.map((version) => ({
            ...at(version),
            round: textOrNull(version.round),
            recordedAt: iso(version.recorded_at),
            ran: version.ran ?? null,
          })),
          files: files.map((file) => ({
            ...at(file),
            path: String(file.path),
            hash: String(file.hash),
            size: Number(file.size),
          })),
          fields: fields.map((field) => ({
            ...at(field),
            name: String(field.name),
            position: Number(field.position),
            component: String(field.component),
            value: field.value ?? null,
          })),
          comments: comments.map((comment) => ({
            ...at(comment),
            seq: String(comment.seq),
            field: String(comment.field),
            person: String(comment.person),
            text: String(comment.text),
            createdAt: iso(comment.created_at),
            anchor: comment.anchor ?? null,
          })),
          reactions: reactions.map((reaction) => ({
            ...at(reaction),
            seq: String(reaction.seq),
            person: String(reaction.person),
            kind: String(reaction.kind),
            roles: Array.isArray(reaction.roles)
              ? reaction.roles.map(String)
              : [],
            counts: reaction.counts === true,
            selectionRevision: Number(reaction.selection_revision ?? 0),
            createdAt: iso(reaction.created_at),
          })),
          library: library.map((file) => ({
            id: String(file.id),
            hash: String(file.hash),
            name: String(file.name),
            mediaType: String(file.media_type),
            size: Number(file.size),
            considered: file.considered === true,
          })),
          actions: actions.map((action) => ({
            seq: String(action.seq),
            file: String(action.file),
            person: textOrNull(action.person),
            round: textOrNull(action.round),
            action: String(action.action),
            createdAt: iso(action.created_at),
            flowRun: textOrNull(action.flow_run),
            stepIndex: numberOrNull(action.step_index),
            version: numberOrNull(action.version),
          })),
        };
      }),

    executions: () =>
      attempt(async () => {
        const [totals] = await sql<Row[]>`
          select count(*)::int as total from ${table("executionRuns")}`;
        const rows = await sql<Row[]>`
          select id::text, artifact, state, in_merge, started_at, revision, document
          from ${table("executionRuns")}
          order by started_at desc, id
          limit ${executionListLimit}`;
        const ids = rows.map((row) => String(row.id));
        const facts = await sql<Row[]>`
          select order_number::text, id::text, type, time, actor_kind, actor_id,
                 payload->>'executionRun' as execution_run, payload
          from ${table("facts")}
          where type = any(${[...executionFactTypes]}::text[])
            and payload->>'executionRun' = any(${ids}::text[])
          order by order_number desc
          limit ${executionFactLimit}`;
        const titles = await titlesOf(rows.map((row) => String(row.artifact)));
        return {
          total: Number(totals?.total ?? 0),
          rows: rows.map(
            (row): ExecutionRow => ({
              id: String(row.id),
              artifact: String(row.artifact),
              artifactTitle: titles.get(String(row.artifact)) ?? null,
              state: String(row.state),
              inMerge: row.in_merge === true,
              startedAt: iso(row.started_at),
              revision: Number(row.revision),
              document: row.document,
            }),
          ),
          facts: facts.map(
            (row): ExecutionFactRow => ({
              order: String(row.order_number),
              id: String(row.id),
              type: String(row.type),
              time: iso(row.time),
              actorKind: String(row.actor_kind),
              actorId: String(row.actor_id),
              executionRun: String(row.execution_run),
              payload: row.payload,
            }),
          ),
        };
      }),

    launches: () =>
      attempt(async () => {
        const rows = await sql<Row[]>`
          select m.id::text, m.admission_order::text, m.stage, m.due_at, m.document,
                 e.document->'rollout' as rollout
          from ${table("managedLaunches")} m
          left join ${table("executionRuns")} e on e.id = m.id
          order by m.admission_order desc
          limit ${launchListLimit}`;
        const ids = rows.map((row) => String(row.id));
        const facts = await sql<Row[]>`
          select sequence::text, launch::text, event
          from ${table("launchFacts")}
          where launch = any(${ids}::uuid[])
          order by sequence desc
          limit ${launchFactLimit}`;
        const decisions = await sql<Row[]>`
          select order_number::text, id::text, time, actor_id, payload
          from ${table("facts")}
          where type = 'launch.decision-requested'
          order by order_number desc
          limit ${decisionLimit}`;
        const artifactOf = (row: Row) => {
          const document = row.document as { artifact?: unknown } | null;
          return typeof document?.artifact === "string"
            ? document.artifact
            : "";
        };
        const titles = await titlesOf(rows.map(artifactOf));
        return {
          rows: rows.map(
            (row): LaunchRow => ({
              id: String(row.id),
              admissionOrder: String(row.admission_order),
              stage: String(row.stage),
              dueAt: isoOrNull(row.due_at),
              document: row.document,
              rollout: row.rollout ?? null,
              artifactTitle: titles.get(artifactOf(row)) ?? null,
            }),
          ),
          facts: facts.map((row) => {
            const event = (row.event ?? {}) as Record<string, unknown>;
            return {
              sequence: String(row.sequence),
              launch: String(row.launch),
              type: String(event.type ?? ""),
              time: String(event.time ?? ""),
              payload: event.payload ?? null,
            };
          }),
          decisions: decisions.map((row) => ({
            order: String(row.order_number),
            id: String(row.id),
            time: iso(row.time),
            person: String(row.actor_id),
            payload: row.payload,
          })),
        };
      }),

    tables: () =>
      attempt(async () => {
        const rows = await sql<Row[]>`
          select c.relname as name, pg_total_relation_size(c.oid)::float8 as bytes
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = ${schema} and c.relkind in ('r', 'p')
          order by c.relname collate "C"`;
        return Promise.all(
          rows.map(async (row): Promise<TableInfo> => {
            const name = String(row.name);
            const counted = await attempt(() =>
              sql.unsafe<Row[]>(
                `select count(*)::float8 as n from ${ident(schema)}.${ident(name)}`,
              ),
            );
            return {
              name,
              rows: counted.ok ? Number(counted.data[0]?.n ?? 0) : null,
              bytes: Number(row.bytes ?? 0),
              problem: counted.ok ? null : counted.problem,
            };
          }),
        );
      }),

    table: (query) =>
      attempt(async () => {
        const columnRows = await sql<Row[]>`
          select a.attname as name, format_type(a.atttypid, a.atttypmod) as type,
                 coalesce(a.attnum = any(i.indkey), false) as key,
                 a.attidentity in ('a', 'd') as identity
          from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
          join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
          left join pg_index i on i.indrelid = c.oid and i.indisprimary
          where n.nspname = ${schema} and c.relname = ${query.name}
            and c.relkind in ('r', 'p')
          order by a.attnum`;
        if (columnRows.length === 0) return null;
        const columns: TableColumn[] = columnRows.map((row) => ({
          name: String(row.name),
          type: String(row.type),
          key: row.key === true,
          identity: row.identity === true,
        }));
        const binary = (column: TableColumn) => column.type === "bytea";
        const select = columns
          .map((column) =>
            binary(column)
              ? `octet_length(${ident(column.name)}) as ${ident(column.name)}`
              : ident(column.name),
          )
          .join(", ");
        const plan = searchPlanOf(columns, query.search);
        const where =
          plan.kind === "all"
            ? ""
            : plan.kind === "none"
              ? " where false"
              : ` where concat_ws(' ', ${plan.columns
                  .map((column) => `${ident(column.name)}::text`)
                  .join(", ")}) ilike $1`;
        const order = orderColumnsOf(columns);
        const keys = sortColumnsOf(columns).map(
          (name) => `${ident(name)} desc nulls last`,
        );
        const from = `${ident(schema)}.${ident(query.name)}`;
        const params = plan.kind === "match" ? [likePattern(query.search)] : [];
        const [count] = await sql.unsafe<Row[]>(
          `select count(*)::float8 as n from ${from}${where}`,
          params,
        );
        const rows = await sql.unsafe<Row[]>(
          `select ${select} from ${from}${where}${
            keys.length ? ` order by ${keys.join(", ")}` : ""
          } limit ${tablePageLimit} offset ${query.offset}`,
          params,
        );
        return {
          name: query.name,
          columns,
          order,
          rows: rows.map((row) =>
            Object.fromEntries(
              columns.map((column) => [column.name, cell(row[column.name])]),
            ),
          ),
          total: Number(count?.n ?? 0),
          offset: query.offset,
          limit: tablePageLimit,
        };
      }),
  };
}
