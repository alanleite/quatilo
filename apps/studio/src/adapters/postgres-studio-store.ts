// The StudioStore in PostgreSQL, on Studio's tables (apps/studio/sql/
// schema.sql; specs/007-studio/data-model.md). It reads an artifact with all
// its flow runs, locking the artifact's row when asked, and stores a
// decision's changes in order.

import { writeContentInTransaction } from "@quatilo/content-store";
import type { Ran } from "@quatilo/contracts";
import { postgresFactStore } from "@quatilo/fact-log";
import type { Sql, TransactionSql } from "postgres";
import { hasArchiveBlockers } from "../domain/archive.ts";
import { executionHold } from "../domain/reopen.ts";
import type { Json } from "../domain/catalog.ts";
import type { Field } from "../domain/fields.ts";
import type { Flow } from "../domain/flow.ts";
import type { LibraryAction } from "../domain/library.ts";
import { actionAvailable } from "../domain/list.ts";
import type {
  Artifact,
  Change,
  CommentAnchor,
  FlowRun,
  Round,
  RoundItem,
  StepRow,
  Version,
} from "../domain/run.ts";
import type { StudioStore } from "../ports.ts";

type Tx = TransactionSql;

const iso = (column: string) =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const sha256 = (text: string): string =>
  new Bun.CryptoHasher("sha256").update(text).digest("hex");

async function insertLibraryAction(tx: Tx, action: LibraryAction) {
  await tx`insert into quatilo.artifact_file_actions
    (artifact, file, person, action, created_at, flow_run, step_index, version, round)
    values (${action.artifact}, ${action.file}, ${action.person}, ${action.action},
      ${action.at}, ${action.flowRun}, ${action.stepIndex}, ${action.version},
      ${action.person === null ? action.round : null})`;
}

/** Rows of one artifact's flow runs, grouped by flow run. */
const byRun = <T extends { flow_run: string }>(rows: readonly T[]) => {
  const map = new Map<string, T[]>();
  for (const row of rows)
    map.set(row.flow_run, [...(map.get(row.flow_run) ?? []), row]);
  return (id: string): readonly T[] => map.get(id) ?? [];
};

async function readArtifact(
  tx: Tx,
  row: {
    id: string;
    created_by: string;
    created_at: string;
    title: string | null;
    title_edited_by_person: boolean;
    tags: string[];
    current_flow_run: string | null;
    archived_at: string | null;
    archived_by: string | null;
    selection_revision: string;
  },
): Promise<Artifact> {
  const libraryFiles = await tx<
    {
      id: string;
      hash: string;
      name: string;
      media_type: string;
      size: string;
      considered: boolean;
    }[]
  >`select id::text, hash, name, media_type, size, considered
    from quatilo.artifact_files where artifact = ${row.id} order by id`;
  const runs = await tx<
    {
      id: string;
      ordinal: number;
      flow: Flow;
      state: FlowRun["state"];
      current_step: number;
      started_by: string;
      started_at: string;
      finished_at: string | null;
      reopened_from: string | null;
      reopened_step: number | null;
      reopen_reason: string | null;
    }[]
  >`select id::text, ordinal, flow, state, current_step, started_by,
      ${tx.unsafe(iso("started_at"))} as started_at,
      ${tx.unsafe(iso("finished_at"))} as finished_at,
      reopened_from::text, reopened_step, reopen_reason
    from quatilo.flow_runs where artifact = ${row.id} order by ordinal`;
  const ids = runs.map((r) => r.id);
  const [
    steps,
    versions,
    fields,
    files,
    inputs,
    comments,
    reactions,
    rounds,
    items,
  ] = await Promise.all([
    tx<
      {
        flow_run: string;
        step_index: number;
        state: StepRow["state"];
        current_version: number | null;
        current_round: string | null;
      }[]
    >`
        select flow_run::text, step_index, state, current_version, current_round::text
        from quatilo.steps where flow_run = any(${ids}::uuid[]) order by step_index`,
    tx<
      {
        flow_run: string;
        step_index: number;
        number: number;
        round: string | null;
        recorded_at: string;
        ran: Ran | null;
        generation_files: Version["generationFiles"];
      }[]
    >`
        select flow_run::text, step_index, number, round::text, ${tx.unsafe(iso("recorded_at"))} as recorded_at, ran, generation_files
        from quatilo.versions where flow_run = any(${ids}::uuid[]) order by step_index, number`,
    tx<
      {
        flow_run: string;
        step_index: number;
        number: number;
        name: string;
        component: string;
        props: Record<string, Json>;
        value_type: Field["valueType"];
        read_only: boolean;
        required: boolean;
        value: Json;
        has_value: boolean;
      }[]
    >`
        select flow_run::text, step_index, number, name, component, props, value_type, read_only, required, value, value is not null as has_value
        from quatilo.version_fields where flow_run = any(${ids}::uuid[]) order by position`,
    tx<
      {
        flow_run: string;
        step_index: number;
        number: number;
        path: string;
        hash: string;
        size: string;
      }[]
    >`
        select flow_run::text, step_index, number, path, hash, size
        from quatilo.version_files where flow_run = any(${ids}::uuid[]) order by path`,
    tx<
      {
        flow_run: string;
        step_index: number;
        number: number;
        field: string;
        person: string;
        value: Json;
        saved_at: string;
      }[]
    >`
        select flow_run::text, step_index, number, field, person, value, ${tx.unsafe(iso("saved_at"))} as saved_at
        from quatilo.inputs where flow_run = any(${ids}::uuid[]) order by saved_at, field, person`,
    tx<
      {
        flow_run: string;
        id: string;
        step_index: number;
        number: number;
        field: string;
        person: string;
        text: string;
        anchor: CommentAnchor | null;
        created_at: string;
      }[]
    >`
        select flow_run::text, id::text, step_index, number, field, person, text, anchor, ${tx.unsafe(iso("created_at"))} as created_at
        from quatilo.comments where flow_run = any(${ids}::uuid[]) order by seq`,
    tx<
      {
        flow_run: string;
        id: string;
        step_index: number;
        number: number;
        person: string;
        kind: "approve" | "request-revision";
        roles: string[];
        counts: boolean;
        snapshot: Record<string, Json>;
        selection_revision: string;
        selection_hashes: string[];
        created_at: string;
      }[]
    >`
        select flow_run::text, id::text, step_index, number, person, kind, roles, counts, snapshot, selection_revision, selection_hashes, ${tx.unsafe(iso("created_at"))} as created_at
        from quatilo.reactions where flow_run = any(${ids}::uuid[]) order by seq`,
    tx<
      {
        flow_run: string;
        id: string;
        step_index: number;
        kind: Round["kind"];
        state: Round["state"];
        attempts_used: number;
        created_at: string;
        generation_files: Round["generationFiles"];
        version_manifests: Round["versionManifests"];
      }[]
    >`
        select flow_run::text, id::text, step_index, kind, state, attempts_used, generation_files, version_manifests, ${tx.unsafe(iso("created_at"))} as created_at
        from quatilo.rounds where flow_run = any(${ids}::uuid[]) order by seq`,
    tx<
      {
        round: string;
        work_item: string;
        attempt_limit: number;
        ending: RoundItem["ending"];
        attempts: number | null;
        problems: string[] | null;
        attempt: number | null;
        runner: string | null;
      }[]
    >`
        select i.round::text, i.work_item::text, i.attempt_limit, i.ending, i.attempts, i.problems, i.attempt, i.runner
        from quatilo.round_items i join quatilo.rounds r on r.id = i.round
        where r.flow_run = any(${ids}::uuid[]) order by i.seq`,
  ]);
  const stepsOf = byRun(steps);
  const versionsOf = byRun(versions);
  const fieldsOf = byRun(fields);
  const filesOf = byRun(files);
  const inputsOf = byRun(inputs);
  const commentsOf = byRun(comments);
  const reactionsOf = byRun(reactions);
  const roundsOf = byRun(rounds);
  const same =
    (v: { step_index: number; number: number }) =>
    (x: { step_index: number; number: number }) =>
      x.step_index === v.step_index && x.number === v.number;
  return {
    id: row.id,
    createdBy: row.created_by,
    createdAt: row.created_at,
    title: row.title,
    titleEditedByPerson: row.title_edited_by_person,
    tags: row.tags,
    currentFlowRun: row.current_flow_run,
    archivedAt: row.archived_at,
    archivedBy: row.archived_by,
    library: {
      revision: Number(row.selection_revision),
      files: libraryFiles.map((file) => ({
        id: file.id,
        artifact: row.id,
        hash: file.hash,
        name: file.name,
        mediaType: file.media_type,
        size: Number(file.size),
        considered: file.considered,
      })),
    },
    runs: runs.map((run) => ({
      id: run.id,
      artifact: row.id,
      ordinal: run.ordinal,
      // A copy stored before flows had requirements has none.
      flow: { ...run.flow, requires: run.flow.requires ?? [] },
      state: run.state,
      reopened:
        run.reopened_from === null ||
        run.reopened_step === null ||
        run.reopen_reason === null
          ? null
          : {
              flowRun: run.reopened_from,
              step: run.reopened_step,
              reason: run.reopen_reason,
            },
      currentStep: run.current_step,
      startedBy: run.started_by,
      startedAt: run.started_at,
      finishedAt: run.finished_at,
      steps: stepsOf(run.id).map((s) => ({
        index: s.step_index,
        state: s.state,
        currentVersion: s.current_version,
        currentRound: s.current_round,
      })),
      versions: versionsOf(run.id).map((v) => ({
        stepIndex: v.step_index,
        number: v.number,
        round: v.round,
        recordedAt: v.recorded_at,
        ran: v.ran,
        generationFiles: v.generation_files,
        fields: fieldsOf(run.id)
          .filter(same(v))
          .map((f) => ({
            name: f.name,
            component: f.component,
            props: f.props,
            valueType: f.value_type,
            readOnly: f.read_only,
            required: f.required,
            ...(f.has_value ? { value: f.value } : {}),
          })),
        files: filesOf(run.id)
          .filter(same(v))
          .map((f) => ({ path: f.path, hash: f.hash, size: Number(f.size) })),
      })),
      inputs: inputsOf(run.id).map((i) => ({
        stepIndex: i.step_index,
        number: i.number,
        field: i.field,
        person: i.person,
        value: i.value,
        savedAt: i.saved_at,
      })),
      comments: commentsOf(run.id).map((c) => ({
        id: c.id,
        stepIndex: c.step_index,
        number: c.number,
        field: c.field,
        person: c.person,
        text: c.text,
        at: c.created_at,
        ...(c.anchor === null ? {} : { anchor: c.anchor }),
      })),
      reactions: reactionsOf(run.id).map((r) => ({
        id: r.id,
        stepIndex: r.step_index,
        number: r.number,
        person: r.person,
        kind: r.kind,
        roles: r.roles,
        counts: r.counts,
        snapshot: r.snapshot,
        selectionRevision: Number(r.selection_revision),
        selectionHashes: r.selection_hashes,
        at: r.created_at,
      })),
      rounds: roundsOf(run.id).map((r) => ({
        id: r.id,
        stepIndex: r.step_index,
        kind: r.kind,
        state: r.state,
        attemptsUsed: r.attempts_used,
        createdAt: r.created_at,
        generationFiles: r.generation_files,
        versionManifests: r.version_manifests,
        items: items
          .filter((i) => i.round === r.id)
          .map((i) => ({
            workItem: i.work_item,
            attemptLimit: i.attempt_limit,
            ending: i.ending,
            attempts: i.attempts,
            problems: i.problems,
            attempt: i.attempt,
            runner: i.runner,
          })),
      })),
    })),
  };
}

const artifactColumns = `id::text, created_by, ${iso("created_at")} as created_at, title, title_edited_by_person,
  tags, current_flow_run::text, ${iso("archived_at")} as archived_at, archived_by, selection_revision`;

async function applyChange(tx: Tx, change: Change): Promise<void> {
  switch (change.kind) {
    case "add-library-action":
      await insertLibraryAction(tx, change.action);
      return;
    case "put-library-file":
      await tx`insert into quatilo.artifact_files
        (id, artifact, hash, name, media_type, size, considered)
        values (${change.file.id}, ${change.artifact}, ${change.file.hash},
          ${change.file.name}, ${change.file.mediaType}, ${change.file.size},
          ${change.file.considered})
        on conflict (id) do update set considered = excluded.considered`;
      await tx`update quatilo.artifacts set selection_revision = ${change.revision}
        where id = ${change.artifact}`;
      break;
    case "insert-artifact":
      await tx`insert into quatilo.artifacts (id, created_by, created_at)
        values (${change.id}, ${change.createdBy}, ${change.createdAt})`;
      return;
    case "set-artifact-title":
      await tx`update quatilo.artifacts set title = ${change.title},
        title_edited_by_person = ${change.human} where id = ${change.artifact}`;
      return;
    case "set-artifact-tags":
      await tx`update quatilo.artifacts set tags = ${[...change.tags]}::text[]
        where id = ${change.artifact}`;
      return;
    case "set-artifact-archived":
      await tx`update quatilo.artifacts set archived_at = ${change.archivedAt},
        archived_by = ${change.by} where id = ${change.artifact}`;
      return;
    case "set-artifact-run":
      await tx`update quatilo.artifacts set current_flow_run = ${change.flowRun}
        where id = ${change.artifact}`;
      return;
    case "insert-flow-run":
      await tx`insert into quatilo.flow_runs
        (id, artifact, ordinal, flow, state, current_step, started_by, started_at,
          reopened_from, reopened_step, reopen_reason)
        values (${change.id}, ${change.artifact}, ${change.ordinal},
          ${tx.json(change.flow as never)}, 'running', 0, ${change.startedBy},
          ${change.startedAt}, ${change.reopened?.flowRun ?? null},
          ${change.reopened?.step ?? null}, ${change.reopened?.reason ?? null})`;
      await tx`insert into quatilo.steps ${tx(
        change.flow.steps.map((_, index) => ({
          flow_run: change.id,
          step_index: index,
          state: "waiting",
        })),
      )}`;
      return;
    case "set-flow-run":
      await tx`update quatilo.flow_runs set state = ${change.state},
        current_step = ${change.currentStep}, finished_at = ${change.finishedAt}
        where id = ${change.id}`;
      return;
    case "set-step":
      await tx`update quatilo.steps set state = ${change.step.state},
        current_version = ${change.step.currentVersion},
        current_round = ${change.step.currentRound}
        where flow_run = ${change.flowRun} and step_index = ${change.step.index}`;
      return;
    case "insert-version": {
      const v = change.version;
      const key = {
        flow_run: change.flowRun,
        step_index: v.stepIndex,
        number: v.number,
      };
      await tx`insert into quatilo.versions (flow_run, step_index, number, round, recorded_at, ran, generation_files)
        values (${change.flowRun}, ${v.stepIndex}, ${v.number}, ${v.round}, ${v.recordedAt}, ${v.ran === null ? null : tx.json(v.ran)}, ${v.generationFiles == null ? null : tx.json(v.generationFiles as never)})`;
      if (v.fields.length > 0)
        await tx`insert into quatilo.version_fields ${tx(
          v.fields.map((f, position) => ({
            ...key,
            name: f.name,
            position,
            component: f.component,
            props: tx.json(f.props as never),
            value_type: tx.json(f.valueType as never),
            read_only: f.readOnly,
            required: f.required,
            value:
              f.value === undefined
                ? null
                : f.value === null
                  ? tx`'null'::jsonb`
                  : tx.json(f.value as never),
          })),
        )}`;
      if (v.files.length > 0)
        await tx`insert into quatilo.version_files ${tx(
          v.files.map((f) => ({
            ...key,
            path: f.path,
            hash: f.hash,
            size: f.size,
          })),
        )}`;
      return;
    }
    case "upsert-input": {
      const i = change.input;
      await tx`insert into quatilo.inputs
        (flow_run, step_index, number, field, person, value, saved_at)
        values (${change.flowRun}, ${i.stepIndex}, ${i.number}, ${i.field},
          ${i.person}, ${tx.json({ v: i.value } as never)}::jsonb -> 'v', ${i.savedAt})
        on conflict (flow_run, step_index, number, field, person)
        do update set value = excluded.value, saved_at = excluded.saved_at`;
      return;
    }
    case "insert-comment": {
      const c = change.comment;
      await tx`insert into quatilo.comments
        (id, flow_run, step_index, number, field, person, text, created_at, anchor)
        values (${c.id}, ${change.flowRun}, ${c.stepIndex}, ${c.number},
          ${c.field}, ${c.person}, ${c.text}, ${c.at},
          ${c.anchor === undefined ? null : tx.json(c.anchor as never)})`;
      return;
    }
    case "insert-reaction": {
      const r = change.reaction;
      await tx`insert into quatilo.reactions
        (id, flow_run, step_index, number, person, kind, roles, counts, snapshot, created_at, selection_revision, selection_hashes)
        values (${r.id}, ${change.flowRun}, ${r.stepIndex}, ${r.number},
          ${r.person}, ${r.kind}, ${[...r.roles]}::text[], ${r.counts},
          ${tx.json(r.snapshot as never)}, ${r.at}, ${r.selectionRevision},
          ${tx.json([...r.selectionHashes])})`;
      return;
    }
    case "insert-round": {
      const r = change.round;
      await tx`insert into quatilo.rounds
        (id, flow_run, step_index, kind, state, attempts_used, created_at, generation_files, version_manifests)
        values (${r.id}, ${change.flowRun}, ${r.stepIndex}, ${r.kind},
          ${r.state}, ${r.attemptsUsed}, ${r.createdAt},
          ${r.generationFiles == null ? null : tx.json(r.generationFiles as never)},
          ${r.versionManifests == null ? null : tx.json(r.versionManifests as never)})`;
      for (const item of r.items)
        await applyChange(tx, { kind: "insert-round-item", round: r.id, item });
      return;
    }
    case "set-round":
      await tx`update quatilo.rounds set state = ${change.state},
        attempts_used = ${change.attemptsUsed} where id = ${change.id}`;
      return;
    case "insert-round-item": {
      const i = change.item;
      await tx`insert into quatilo.round_items
        (work_item, round, attempt_limit, ending, attempts, problems, attempt, runner)
        values (${i.workItem}, ${change.round}, ${i.attemptLimit}, ${i.ending},
          ${i.attempts}, ${i.problems === null ? null : tx.json([...i.problems] as never)},
          ${i.attempt}, ${i.runner})`;
      return;
    }
    case "set-round-item": {
      const i = change.item;
      await tx`update quatilo.round_items set ending = ${i.ending},
        attempts = ${i.attempts},
        problems = ${i.problems === null ? null : tx.json([...i.problems] as never)},
        attempt = ${i.attempt}, runner = ${i.runner}
        where work_item = ${i.workItem}`;
      return;
    }
  }
}

export function createPostgresStudioStore(sql: Sql): StudioStore<Tx> {
  const factStore = postgresFactStore(sql);
  return {
    storeContent: writeContentInTransaction,
    async libraryActions(tx, artifact) {
      const rows = await tx<
        {
          artifact: string;
          file: string;
          person: string | null;
          action: "attached" | "considered" | "disregarded" | "added";
          round: string | null;
          at: string;
          flow_run: string | null;
          step_index: number | null;
          version: number | null;
        }[]
      >`select artifact::text, file::text, person, action, round::text,
          ${tx.unsafe(iso("created_at"))} as at, flow_run::text, step_index, version
        from quatilo.artifact_file_actions where artifact = ${artifact} order by seq`;
      return rows.map(
        (row) =>
          ({
            artifact: row.artifact,
            file: row.file,
            person: row.person,
            action: row.action,
            at: row.at,
            flowRun: row.flow_run,
            stepIndex: row.step_index,
            version: row.version,
            ...(row.person === null ? { round: row.round } : {}),
          }) as LibraryAction,
      );
    },
    async addLibraryAction(tx, action) {
      await insertLibraryAction(tx, action);
    },
    async libraryOperation(tx, artifact, person, id) {
      const [row] = await tx<{ fingerprint: string; result: unknown }[]>`
        select fingerprint, result from quatilo.artifact_file_operations
        where artifact = ${artifact} and person = ${person} and operation_id = ${id}`;
      return row === undefined ? null : { artifact, person, id, ...row };
    },
    async addLibraryOperation(tx, operation) {
      await tx`insert into quatilo.artifact_file_operations
        (artifact, person, operation_id, fingerprint, result)
        values (${operation.artifact}, ${operation.person}, ${operation.id},
          ${operation.fingerprint}, ${tx.json(operation.result as never)})`;
    },
    async transaction(work) {
      const box = await sql.begin(async (tx) => {
        const { commit, result } = await work(tx);
        if (!commit) await tx.rollback();
        return { result };
      });
      return box.result;
    },

    async loadArtifact(tx, id, lock) {
      const [row] = lock
        ? await tx`select ${tx.unsafe(artifactColumns)} from quatilo.artifacts
            where id = ${id} for update`
        : // A read holds writers off until it ends, so its several queries
          // see one state of the artifact (code review, round 1).
          await tx`select ${tx.unsafe(artifactColumns)} from quatilo.artifacts
            where id = ${id} for share`;
      return row === undefined
        ? null
        : readArtifact(tx, row as Parameters<typeof readArtifact>[1]);
    },

    async hasOngoingWork(tx, artifact) {
      const work = await tx<{ id: string; state: string }[]>`
        select id::text, state from quatilo.work_items where artifact = ${artifact}`;
      const ids = work.map((item) => item.id);
      const facts = await factStore.ofArtifact(tx, artifact);
      const pending = await Promise.all([
        factStore.pending(tx, "studio", artifact, ids),
        factStore.pending(tx, "studio-artifact-events", artifact, ids),
        factStore.pending(tx, "orchestrator", artifact, ids),
      ]);
      return hasArchiveBlockers(artifact, work, facts, ...pending);
    },

    async executionHold(tx, artifact) {
      return executionHold(
        await factStore.ofArtifact(tx, artifact),
        await factStore.pending(tx, "orchestrator", artifact, []),
      );
    },

    async listArtifacts(tx, archived) {
      const rows = await tx`select ${tx.unsafe(artifactColumns)}
        from quatilo.artifacts where (archived_at is not null) = ${archived}
        order by created_at desc, id for share`;
      const all: Artifact[] = [];
      for (const row of rows)
        all.push(
          await readArtifact(tx, row as Parameters<typeof readArtifact>[1]),
        );
      return all;
    },
    async listCandidates(tx, query) {
      const rows = await tx<
        {
          id: string;
          title: string | null;
          tags: string[];
          created_by: string;
          created_at: string;
          updated_at: string;
          archived_at: string | null;
          archived_by: string | null;
          run_id: string | null;
          flow: Flow | null;
          run_state: FlowRun["state"] | null;
          current_step: number | null;
          step_state: StepRow["state"] | null;
          current_version: number | null;
          reacted: boolean;
          fields: { readOnly: boolean; required: boolean; input: unknown }[];
          finished_runs: {
            id: string;
            flow: { id: string; name: string; version: number };
            finishedAt: string;
          }[];
          stopped_executions: string[];
          stopped_details: {
            executionRun: string;
            kind: string;
            reason: string;
          }[];
          pending_launches: {
            launch: string;
            execution: string;
            reason: string;
          }[];
        }[]
      >`
        select a.id::text, a.title, a.tags, a.created_by,
          to_char(a.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_at,
          to_char(a.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_at,
          ${tx.unsafe(iso("a.archived_at"))} as archived_at, a.archived_by,
          f.id::text as run_id, f.flow, f.state as run_state, f.current_step,
          s.state as step_state, s.current_version,
          exists (select 1 from quatilo.reactions r
            where r.flow_run = f.id and r.step_index = f.current_step
              and r.number = s.current_version and r.person = ${query.person}
              and r.selection_revision = a.selection_revision) as reacted,
          coalesce((
            select jsonb_agg(jsonb_build_object(
              'readOnly', vf.read_only, 'required', vf.required, 'input', i.value))
            from quatilo.version_fields vf
            left join quatilo.inputs i on i.flow_run = vf.flow_run
              and i.step_index = vf.step_index and i.number = vf.number
              and i.field = vf.name and i.person = ${query.person}
            where vf.flow_run = f.id and vf.step_index = f.current_step
              and vf.number = s.current_version
          ), '[]'::jsonb) as fields,
          coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', fr.id::text,
              'flow', jsonb_build_object('id', fr.flow->'id', 'name', fr.flow->'name',
                'version', fr.flow->'version'),
              'finishedAt', ${tx.unsafe(iso("fr.finished_at"))}) order by fr.finished_at, fr.ordinal)
            from quatilo.flow_runs fr
            where fr.artifact = a.id and fr.state = 'finished'
          ), '[]'::jsonb) as finished_runs,
          coalesce(stopped.executions, array[]::text[]) as stopped_executions,
           coalesce(stopped.details, '[]'::jsonb) as stopped_details,
           coalesce((
             select jsonb_agg(jsonb_build_object(
               'launch', latest.event->>'launch',
               'execution', latest.event->>'execution',
               'reason', latest.event->'pending'->>'reason') order by latest.position)
             from (
               select distinct on (event->>'launch') event, position
               from quatilo.artifact_events
               where artifact = a.id::text and event->>'type' = 'launch.progress-changed'
               order by event->>'launch', position desc
             ) latest
             where jsonb_typeof(latest.event->'pending') = 'object'
           ), '[]'::jsonb) as pending_launches
        from quatilo.artifacts a
        left join lateral (
          select id, flow, state, current_step from quatilo.flow_runs
          where artifact = a.id order by ordinal desc limit 1
        ) f on true
        left join quatilo.steps s on s.flow_run = f.id
          and s.step_index = f.current_step and f.state = 'running'
        left join lateral (
          select
            array_agg(started.event->'execution'->>'id')
              filter (where started.event is not null) as executions,
            jsonb_agg(jsonb_build_object(
              'executionRun', latest.event->>'executionRun',
              'kind', coalesce(latest.event->'pending'->>'kind', latest.event->>'kind'),
              'reason', coalesce(latest.event->'pending'->>'reason', latest.event->>'reason')
            ) order by latest.position) as details
          from (
            select distinct on (event->>'executionRun') event, position
            from quatilo.artifact_events
            where artifact = a.id::text and event->>'type' in (
              'execution-rollout.wait-changed', 'execution-run.stopped',
              'execution-run.resolved', 'execution-run.finished', 'execution-run.cancelled'
            )
            order by event->>'executionRun', position desc
          ) latest
          left join quatilo.artifact_events started
            on started.artifact = a.id::text
            and started.event->>'type' = 'execution-run.started'
            and started.event->>'executionRun' = latest.event->>'executionRun'
          where latest.event->>'type' = 'execution-run.stopped'
            or jsonb_typeof(latest.event->'pending') = 'object'
        ) stopped on true
        where (${query.filters.archive} = 'all' or
          (a.archived_at is not null) = (${query.filters.archive} = 'archived'))
          and (${query.filters.flow}::text is null or f.flow->>'id' = ${query.filters.flow})
          and (${query.filters.tag ?? null}::text is null or a.tags @> array[${query.filters.tag ?? null}::text])
          and (${query.filters.finishedFlow ?? null}::text is null or exists (
            select 1 from quatilo.flow_runs fr where fr.artifact = a.id
              and fr.state = 'finished' and fr.flow->>'id' = ${query.filters.finishedFlow ?? null}))
          and (${query.filters.step}::text is null or
            (f.state = 'running' and f.flow->'steps'->f.current_step->>'id' = ${query.filters.step}))
          and (not ${query.filters.executionStopped ?? false} or stopped.details is not null)
          and (${query.filters.updatedSince}::timestamptz is null or a.updated_at >= ${query.filters.updatedSince}::timestamptz)
          and (${query.position?.createdAt ?? null}::timestamptz is null or
            a.created_at < ${query.position?.createdAt ?? null}::timestamptz or
            (a.created_at = ${query.position?.createdAt ?? null}::timestamptz and
              a.id > ${query.position?.id ?? null}::uuid))
        order by a.created_at desc, a.id asc limit ${query.limit}`;
      return rows.map((row) => {
        const decl =
          row.run_state === "running" && row.current_step !== null
            ? row.flow?.steps[row.current_step]
            : undefined;
        return {
          summary: {
            id: row.id,
            title: row.title,
            tags: row.tags,
            createdBy: row.created_by,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            archived: row.archived_at !== null,
            archivedAt: row.archived_at,
            archivedBy: row.archived_by,
            ...(row.stopped_details.length > 0
              ? { stoppedExecutions: row.stopped_details }
              : {}),
            ...(row.pending_launches.length > 0
              ? { pendingLaunches: row.pending_launches }
              : {}),
            flowRun:
              row.run_id === null || row.flow === null || row.run_state === null
                ? null
                : {
                    id: row.run_id,
                    flow: {
                      id: row.flow.id,
                      name: row.flow.name,
                      version: row.flow.version,
                    },
                    state: row.run_state,
                    step:
                      decl === undefined || row.step_state === null
                        ? null
                        : {
                            id: decl.id,
                            name: decl.name,
                            state: row.step_state,
                            version: row.current_version,
                          },
                  },
            finishedFlowRuns: row.finished_runs,
          },
          position: { createdAt: row.created_at, id: row.id },
          requiredRoles: decl?.rule.roles ?? [],
          stoppedExecutions: row.stopped_executions,
          reacted: row.reacted,
          actionAvailable:
            decl !== undefined && actionAvailable(row.fields, decl.skills),
        };
      });
    },

    async artifactOfFlowRun(tx, flowRun) {
      const [row] = await tx<{ artifact: string }[]>`
        select artifact::text from quatilo.flow_runs where id = ${flowRun}`;
      return row?.artifact ?? null;
    },

    async artifactOfWorkItem(tx, workItem) {
      const [row] = await tx<{ artifact: string }[]>`
        select f.artifact::text from quatilo.round_items i
        join quatilo.rounds r on r.id = i.round
        join quatilo.flow_runs f on f.id = r.flow_run
        where i.work_item = ${workItem}`;
      return row?.artifact ?? null;
    },

    async apply(tx, artifact, changes) {
      for (const change of changes) await applyChange(tx, change);
      await tx`update quatilo.artifacts set revision = revision + 1,
        updated_at = greatest(updated_at, clock_timestamp())
        where id = ${artifact}`;
      await tx`update quatilo.artifact_collection_revision
        set revision = revision + 1 where singleton = true`;
    },

    async revision(artifact) {
      const [row] = await sql<{ revision: string }[]>`
        select revision from quatilo.artifacts where id = ${artifact}`;
      return row === undefined ? null : Number(row.revision);
    },
    async collectionRevision() {
      const [row] = await sql<{ revision: string }[]>`
        select revision from quatilo.artifact_collection_revision where singleton = true`;
      if (row === undefined) throw new Error("missing collection revision");
      return Number(row.revision);
    },

    async createSession(token, username, expiresAt) {
      await sql`insert into quatilo.session_tokens (token_hash, username, expires_at)
        values (${sha256(token)}, ${username}, ${expiresAt})`;
    },

    async personOfToken(token, now) {
      const [row] = await sql<{ username: string }[]>`
        select username from quatilo.session_tokens
        where token_hash = ${sha256(token)} and expires_at > ${now}`;
      return row?.username ?? null;
    },

    async endSession(token, now) {
      await sql`update quatilo.session_tokens set expires_at = ${now}
        where token_hash = ${sha256(token)} and expires_at > ${now}`;
    },

    async endSessions(username, now) {
      await sql`update quatilo.session_tokens set expires_at = ${now}
        where username = ${username} and expires_at > ${now}`;
    },
  };
}
