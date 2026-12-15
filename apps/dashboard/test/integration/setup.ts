// A schema of its own, `dashboard_test`, built from the same SQL files as
// schema preparation, so these tests read the real tables and never touch
// the `quatilo` schema that other work shares. The dashboard's own
// connection stays read only; only this setup writes.
import { join } from "node:path";
import postgres, { type Sql } from "postgres";
import { databaseUrl, describeTarget } from "../../../../scripts/database.ts";
import { migrations, schemaFiles } from "../../../../scripts/db-prepare.ts";
import type { Seed } from "../../src/testing/seed.ts";

export const testSchema = "dashboard_test";
const repositoryRoot = join(import.meta.dir, "../../../..");

export async function connectAdmin(): Promise<Sql> {
  const url = databaseUrl();
  const sql = postgres(url, { max: 1, connect_timeout: 5, onnotice: () => {} });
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

/** Creates `dashboard_test` again and stores `seed` in it. */
export async function seedSchema(admin: Sql, seed: Seed): Promise<void> {
  await admin.begin(async (tx) => {
    await tx.unsafe(
      `drop schema if exists ${testSchema} cascade; create schema ${testSchema}`,
    );
    const own = (text: string) =>
      text.replace(/\bquatilo(?=\.|\s|;|$)/g, testSchema);
    for (const file of schemaFiles)
      await tx.unsafe(own(await Bun.file(join(repositoryRoot, file)).text()));
    for (const migration of migrations) await tx.unsafe(own(migration.text));
    for (const fact of seed.facts)
      await tx`insert into ${tx(`${testSchema}.facts`)}
        (id, type, version, time, producer, actor_kind, actor_id, artifact,
         artifact_version, flow_run, caused_by, payload)
        values (${fact.id}, ${fact.type}, ${fact.version}, ${fact.time},
         ${fact.producer}, ${fact.actorKind}, ${fact.actorId}, ${fact.artifact},
         ${fact.artifactVersion}, ${fact.flowRun}, ${fact.causedBy},
         ${tx.json(fact.payload as never)})`;
    for (const item of seed.items)
      await tx`insert into ${tx(`${testSchema}.work_items`)}
        (id, type, version, time, producer, actor_kind, actor_id, artifact,
         flow_run, caused_by, payload, enqueued_at, state, attempt,
         failed_attempts, lease_ends_at)
        values (${item.id}, ${item.type}, 1, ${item.enqueuedAt}, ${item.producer},
         'component', ${item.actorId}, ${item.artifact}, ${item.flowRun},
         ${item.causedBy}, ${tx.json(item.payload as never)}, ${item.enqueuedAt},
         ${item.state}, ${item.attempt}, ${item.failedAttempts}, ${item.leaseEndsAt})`;
    const extraColumns = [
      ...new Set(
        seed.attempts.flatMap((attempt) => Object.keys(attempt.extra)),
      ),
    ];
    for (const column of extraColumns) {
      if (!/^[a-z_][a-z0-9_]*$/.test(column))
        throw new Error(`not a column name: ${column}`);
      await tx.unsafe(
        `alter table ${testSchema}.work_attempts add column if not exists ${column} text`,
      );
    }
    for (const attempt of seed.attempts) {
      const row = {
        item_id: attempt.itemId,
        attempt: attempt.attempt,
        claimed_at: attempt.claimedAt,
        lease_ends_at: attempt.leaseEndsAt,
        ended_at: attempt.endedAt,
        ending: attempt.ending,
        diagnostic: attempt.diagnostic,
        ...(attempt.extra as Record<string, string | null>),
      };
      await tx`insert into ${tx(`${testSchema}.work_attempts`)} ${tx(row)}`;
    }
    for (const content of seed.contents)
      await tx`insert into ${tx(`${testSchema}.contents`)} (hash, bytes, size)
        values (${content.hash}, ${Buffer.from(content.bytes)}, ${content.bytes.length})`;
    for (const reader of seed.readers)
      await tx`insert into ${tx(`${testSchema}.reader_positions`)} (reader, last_order)
        values (${reader.reader}, ${reader.lastOrder})`;
    const studio = seed.studio;
    if (studio) {
      const into = (table: string) => tx(`${testSchema}.${table}`);
      for (const a of studio.artifacts)
        await tx`insert into ${into("artifacts")}
          (id, created_by, created_at, updated_at, title, archived_at,
           archived_by, selection_revision, current_flow_run)
          values (${a.id}, ${a.createdBy}, ${a.createdAt}, ${a.updatedAt ?? a.createdAt},
           ${a.title}, ${a.archivedAt}, ${a.archivedBy}, ${a.selectionRevision},
           ${a.currentFlowRun})`;
      for (const r of studio.flowRuns)
        await tx`insert into ${into("flow_runs")}
          (id, artifact, ordinal, flow, state, current_step, started_by,
           started_at, finished_at)
          values (${r.id}, ${r.artifact}, ${r.ordinal}, ${tx.json(r.flow as never)},
           ${r.state}, ${r.currentStep}, ${r.startedBy}, ${r.startedAt}, ${r.finishedAt})`;
      for (const v of studio.versions)
        await tx`insert into ${into("rounds")}
          (id, flow_run, step_index, kind, state, attempts_used, created_at)
          select ${v.round}, ${v.flowRun}, ${v.stepIndex}, 'start', 'recorded', 1, ${v.recordedAt}
          where ${v.round}::uuid is not null on conflict do nothing`;
      for (const s of studio.steps)
        await tx`insert into ${into("steps")}
          (flow_run, step_index, state, current_version)
          values (${s.flowRun}, ${s.stepIndex}, ${s.state}, ${s.currentVersion})`;
      for (const v of studio.versions)
        await tx`insert into ${into("versions")}
          (flow_run, step_index, number, round, recorded_at, ran)
          values (${v.flowRun}, ${v.stepIndex}, ${v.number}, ${v.round},
           ${v.recordedAt}, ${v.ran === null ? null : tx.json(v.ran as never)})`;
      for (const f of studio.files)
        await tx`insert into ${into("version_files")}
          (flow_run, step_index, number, path, hash, size)
          values (${f.flowRun}, ${f.stepIndex}, ${f.number}, ${f.path}, ${f.hash}, ${f.size})`;
      for (const f of studio.fields)
        await tx`insert into ${into("version_fields")}
          (flow_run, step_index, number, name, position, component, props,
           value_type, read_only, required, value)
          values (${f.flowRun}, ${f.stepIndex}, ${f.number}, ${f.name}, ${f.position},
           ${f.component}, '{}'::jsonb, '{"type":"string"}'::jsonb, true, false,
           ${f.value === null ? null : tx.json(f.value as never)})`;
      for (const c of studio.comments)
        await tx`insert into ${into("comments")}
          (id, flow_run, step_index, number, field, person, text, created_at, anchor)
          values (gen_random_uuid(), ${c.flowRun}, ${c.stepIndex}, ${c.number},
           ${c.field}, ${c.person}, ${c.text}, ${c.createdAt},
           ${c.anchor === null ? null : tx.json(c.anchor as never)})`;
      for (const r of studio.reactions)
        await tx`insert into ${into("reactions")}
          (id, flow_run, step_index, number, person, kind, roles, counts,
           snapshot, created_at, selection_revision)
          values (gen_random_uuid(), ${r.flowRun}, ${r.stepIndex}, ${r.number},
           ${r.person}, ${r.kind}, ${r.roles as string[]}, ${r.counts}, '{}'::jsonb,
           ${r.createdAt}, ${r.selectionRevision})`;
      for (const f of studio.library)
        await tx`insert into ${into("artifact_files")}
          (id, artifact, hash, name, media_type, size, considered)
          values (${f.id}, ${f.artifact}, ${f.hash}, ${f.name}, ${f.mediaType},
           ${f.size}, ${f.considered})`;
      for (const a of studio.actions)
        await tx`insert into ${into("artifact_file_actions")}
          (artifact, file, person, round, action, created_at, flow_run,
           step_index, version)
          values (${a.artifact}, ${a.file}, ${a.person}, ${a.round}, ${a.action},
           ${a.createdAt}, ${a.flowRun}, ${a.stepIndex}, ${a.version})`;
    }
    const orchestrator = seed.orchestrator;
    if (orchestrator) {
      const into = (table: string) => tx(`${testSchema}.${table}`);
      for (const e of orchestrator.executions)
        await tx`insert into ${into("execution_runs")}
          (id, artifact, state, in_merge, started_at, revision, document)
          values (${e.id}, ${e.artifact}, ${e.state}, ${e.inMerge}, ${e.startedAt},
           ${e.revision}, ${tx.json(e.document as never)})`;
      for (const l of orchestrator.launches)
        await tx`insert into ${into("managed_launches")}
          (id, admission_order, stage, due_at, document)
          values (${l.id}, ${l.admissionOrder}, ${l.stage}, ${l.dueAt},
           ${tx.json(l.document as never)})`;
      for (const f of orchestrator.launchFacts)
        await tx`insert into ${into("launch_facts")} (launch, fact, event)
          values (${f.launch}, gen_random_uuid(), ${tx.json({ type: f.type, time: f.time, payload: f.payload } as never)})`;
    }
  });
}

export async function dropSchema(admin: Sql): Promise<void> {
  await admin.unsafe(`drop schema if exists ${testSchema} cascade`);
}
