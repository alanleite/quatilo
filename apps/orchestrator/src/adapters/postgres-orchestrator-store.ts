// The OrchestratorStore in PostgreSQL (apps/orchestrator/sql/schema.sql;
// specs/016-orchestrator/research.md R4): one row per execution run with its
// state as a document, checked against a strict schema when read.
import { mergeMethod, previewPorts } from "@quatilo/contracts";
import type { Sql, TransactionSql } from "postgres";
import { z } from "zod";
import type { FollowedPull } from "../domain/follow.ts";
import { validateLaunchFact } from "../domain/launch.ts";
import { managedLaunchSchema } from "../domain/managed-launch.ts";
import {
  currentStep,
  type ExecutionRun,
  waitingForRolloutCheck,
} from "../domain/run.ts";
import type { OrchestratorStore } from "../ports.ts";

const text = z.string();
const nullableText = z.string().nullable();

const followedOf = (row: Readonly<Record<string, unknown>>): FollowedPull => ({
  artifact: String(row.artifact),
  service: String(row.service),
  number: Number(row.number),
  url: String(row.url),
  executionRun: String(row.execution_run),
  since: Number(row.since),
});
const need = z.enum(["decision", "input", "plan-change"]).nullable();
const prepare = z.enum(["continue", "update", "from-scratch"]);
const onFail = z.strictObject({ backTo: text }).nullable();

const runSchema = z.strictObject({
  id: text,
  artifact: text,
  flowRun: text,
  execution: z.strictObject({
    id: text,
    version: z.number().int(),
    name: text,
    rollout: z.strictObject({ flow: text, step: text }).optional(),
    restartRoles: z.array(text),
    /** Absent on executions without title prefixes and on runs stored before them. */
    pullRequest: z
      .strictObject({ titlePrefixes: z.record(text, text) })
      .optional(),
    steps: z.array(
      z.union([
        z.strictObject({
          kind: z.literal("session"),
          id: text,
          skill: text,
          model: text.optional(),
          thinking: text.optional(),
          contextLimit: z.number().int(),
          timeoutSeconds: z.number().int(),
          preview: previewPorts.optional(),
          onFail,
        }),
        z.strictObject({
          kind: z.literal("merge"),
          id: text,
          waitMinutes: z.number().int(),
          onFail,
        }),
      ]),
    ),
    limits: z.record(text, z.number().int()),
  }),
  rollout: z
    .strictObject({
      flowRun: text,
      flow: text,
      step: text,
      version: z.number().int().positive(),
      specHash: text,
      rolloutHash: text,
    })
    .optional(),
  cause: z.union([
    z.strictObject({
      kind: z.literal("listener"),
      listener: text,
      fact: text,
    }),
    z.strictObject({
      kind: z.literal("restart"),
      executionRun: text,
      by: text,
      fact: text,
    }),
  ]),
  /** Absent on runs stored before running again was delivered. */
  notes: z.array(z.strictObject({ by: text, text })).default([]),
  branch: text,
  state: z.enum(["going", "finished", "cancelled", "stopped"]),
  step: z.number().int(),
  waiting: nullableText,
  merge: z
    .strictObject({
      startedAt: text,
      reviewPausedAt: nullableText.default(null),
      refusals: z.number().int(),
      observed: z.boolean(),
      pulls: z.array(
        z.strictObject({
          service: text,
          repository: text,
          number: z.number().int(),
          url: text,
          head: text,
          updateAskedAt: nullableText,
          state: z.enum(["open", "merging", "merged"]),
          commit: nullableText,
          policy: z
            .strictObject({ method: mergeMethod, base: text })
            .optional(),
          checked: z
            .strictObject({
              attempt: text,
              head: text,
              generation: text,
              observed: z.array(
                z.strictObject({
                  capability: z.enum(["flags", "metrics"]),
                  data: z.unknown(),
                }),
              ),
            })
            .optional(),
        }),
      ),
    })
    .nullable(),
  returns: z.record(text, z.number().int()),
  carried: z
    .strictObject({
      from: text,
      reason: text,
      returns: z.number().int(),
      max: z.number().int(),
      prepare,
    })
    .nullable(),
  starts: z.array(
    z.strictObject({
      step: text,
      start: z.number().int(),
      workItem: nullableText,
      prepare: prepare.nullable(),
      startedAt: text,
      endedAt: nullableText,
      outcome: z.enum(["done", "failed", "needs"]).nullable(),
      reason: nullableText,
      need,
      files: z
        .array(
          z.strictObject({
            path: text,
            hash: text,
            size: z.number().int().nonnegative(),
          }),
        )
        .default([]),
    }),
  ),
  ended: z.strictObject({ kind: text, reason: nullableText, need }).nullable(),
  startedAt: text,
  endedAt: nullableText,
  revision: z.number().int(),
});

function parseRun(document: unknown, revision: string | number): ExecutionRun {
  const parsed = runSchema.safeParse({
    ...(document as Record<string, unknown>),
    revision: Number(revision),
  });
  if (!parsed.success)
    throw new Error(
      `a stored execution run is malformed: ${parsed.error.message}`,
    );
  return parsed.data as ExecutionRun;
}

export function createPostgresOrchestratorStore(
  sql: Sql,
): OrchestratorStore<TransactionSql> {
  return {
    async transaction(work) {
      const box = await sql.begin(async (tx) => {
        const { commit, result } = await work(tx);
        if (!commit) await tx.rollback();
        return { result };
      });
      return box.result;
    },

    async lockLaunch(tx, launch) {
      await tx`select pg_advisory_xact_lock(hashtextextended(${`quatilo.launch:${launch}`}, 0))`;
    },

    async launchHistory(tx, launch) {
      const rows = await tx`select event from quatilo.launch_facts
        where launch = ${launch} order by sequence`;
      return rows.map((row) => row.event as Readonly<Record<string, unknown>>);
    },

    async projectLaunch(tx, launch, event) {
      validateLaunchFact(launch, event);
      await tx`insert into quatilo.launch_facts (launch, fact, event)
        values (${launch}, ${event.id as string}, ${tx.json(event as never)})`;
    },
    async managedLaunch(tx, id) {
      const [row] =
        await tx`select document from quatilo.managed_launches where id = ${id}`;
      return row === undefined ? null : managedLaunchSchema.parse(row.document);
    },
    async managedLaunches(tx) {
      const rows = await tx`select document from quatilo.managed_launches
        where stage not in ('protected', 'promoted') or due_at is not null
        order by admission_order`;
      return rows.map((row) => managedLaunchSchema.parse(row.document));
    },
    async saveManagedLaunch(tx, launch) {
      await tx`insert into quatilo.managed_launches (id, admission_order, stage, due_at, document)
        values (${launch.view.launch}, ${launch.order}, ${launch.view.stage},
          ${launch.dueAt ?? launch.alertDueAt}, ${tx.json(launch as never)})
        on conflict (id) do update set stage = excluded.stage, due_at = excluded.due_at,
          document = excluded.document`;
    },

    async loadRun(tx, id, lock) {
      const [row] = lock
        ? await tx`select document, revision from quatilo.execution_runs
            where id = ${id} for update`
        : await tx`select document, revision from quatilo.execution_runs
            where id = ${id}`;
      return row === undefined ? null : parseRun(row.document, row.revision);
    },

    async isArtifactArchived(tx, artifact) {
      const [row] = await tx<{ archived_at: Date | null }[]>`
        select archived_at from quatilo.lock_artifact_archive(${artifact}::uuid)`;
      return row === undefined || row.archived_at !== null;
    },

    async runOfWorkItem(tx, workItem) {
      const [row] = await tx`select execution_run::text as id
        from quatilo.execution_work_items where work_item = ${workItem}`;
      return (row?.id as string | undefined) ?? null;
    },

    async holdingRun(tx, artifact) {
      const [row] = await tx`select id::text from quatilo.execution_runs
        where artifact = ${artifact} and state in ('going', 'stopped')`;
      return (row?.id as string | undefined) ?? null;
    },

    async runsInMerge() {
      const rows = await sql`select id::text from quatilo.execution_runs
        where in_merge order by started_at, id`;
      return rows.map((r) => r.id as string);
    },

    async followPullRequest(tx, pull) {
      await tx`insert into quatilo.followed_pull_requests
          (artifact, service, number, url, execution_run, since)
        values (${pull.artifact}, ${pull.service}, ${pull.number}, ${pull.url},
          ${pull.executionRun}, ${pull.since})
        on conflict (artifact, service, number) do update
          set url = excluded.url, execution_run = excluded.execution_run,
            since = excluded.since`;
    },

    async unfollowPullRequest(tx, key, before) {
      await tx`delete from quatilo.followed_pull_requests
        where artifact = ${key.artifact} and service = ${key.service}
          and number = ${key.number}
          and (${before ?? null}::bigint is null or since < ${before ?? null}::bigint)`;
    },

    async followedPullRequest(tx, key) {
      const rows = await tx`select artifact, service, number, url,
          execution_run::text as execution_run, since
        from quatilo.followed_pull_requests
        where artifact = ${key.artifact} and service = ${key.service}
          and number = ${key.number}
        for update`;
      const row = rows[0];
      return row === undefined ? null : followedOf(row);
    },

    async pullRequestsToRead() {
      const rows = await sql`select p.artifact, p.service, p.number, p.url,
          p.execution_run::text as execution_run, p.since
        from quatilo.followed_pull_requests p
        where not exists (select 1 from quatilo.execution_runs r
          where r.artifact = p.artifact and (r.state = 'going' or r.in_merge))
        order by p.since`;
      return rows.map(followedOf);
    },

    async saveRun(tx, run) {
      const { revision, ...document } = run;
      const inMerge =
        (run.state === "going" || waitingForRolloutCheck(run)) &&
        currentStep(run)?.kind === "merge";
      await tx`insert into quatilo.execution_runs
          (id, artifact, state, in_merge, started_at, revision, document)
        values (${run.id}, ${run.artifact}, ${run.state}, ${inMerge},
          ${run.startedAt}, ${revision}, ${tx.json(document as never)})
        on conflict (id) do update set state = excluded.state,
          in_merge = excluded.in_merge, revision = excluded.revision,
          document = excluded.document`;
      if (run.waiting !== null)
        await tx`insert into quatilo.execution_work_items (work_item, execution_run)
          values (${run.waiting}, ${run.id}) on conflict (work_item) do nothing`;
    },
  };
}
