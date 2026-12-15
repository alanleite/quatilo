// The development database in memory, answering as the PostgreSQL adapter
// does, including for missing tables and an unreachable database.
import { problemOf } from "../domain/problem.ts";
import {
  type ContentRow,
  contentLimit,
  type FactRow,
  failed,
  ok,
  type Problem,
  quatiloTables,
  queueItemLimit,
  type Read,
  type RunFactsRow,
  type TableNames,
  type WorkItemRow,
} from "../domain/rows.ts";
import {
  type ArtifactRead,
  type ArtifactSummary,
  artifactDetailLimit,
  artifactListLimit,
} from "../domain/artifacts.ts";
import {
  decisionLimit,
  type ExecutionsRead,
  executionFactLimit,
  executionFactTypes,
  executionListLimit,
  type LaunchesRead,
  launchFactLimit,
  launchListLimit,
} from "../domain/launches.ts";
import {
  orderColumnsOf,
  searchPlanOf,
  sortColumnsOf,
  type TableColumn,
  type TableInfo,
  tablePageLimit,
} from "../domain/tables.ts";
import type { DevDatabase } from "../ports.ts";
import type { Seed, Situation, StudioSeed } from "./seed.ts";

type StudioSeedArtifact = StudioSeed["artifacts"][number];

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The first `path` of an object, at any depth, whose `hash` is `hash`. */
const pathFor = (value: unknown, hash: string): string | null => {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = pathFor(entry, hash);
      if (found !== null) return found;
    }
    return null;
  }
  if (value === null || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (record.hash === hash && typeof record.path === "string")
    return record.path;
  return pathFor(Object.values(record), hash);
};

export function createFakeDevDatabase(
  seed: Seed,
  situation: Situation = {},
  now = "2026-12-07T10:25:00.000Z",
): DevDatabase {
  const facts: readonly FactRow[] = seed.facts.map((fact, index) => ({
    ...fact,
    order: String(index + 1),
  }));
  const skillOf = (payload: unknown) => {
    const session = (payload as { session?: { skill?: unknown } } | null)
      ?.session;
    return typeof session?.skill === "string" ? session.skill : null;
  };
  const items: readonly WorkItemRow[] = seed.items.map((item, index) => ({
    ...item,
    seq: String(index + 1),
    flowOrdinal: seed.items
      .slice(0, index + 1)
      .filter(
        (other) =>
          other.flowRun === item.flowRun &&
          skillOf(other.payload) === skillOf(item.payload),
      ).length,
  }));
  const missing = (key: keyof TableNames): Problem | null =>
    situation.missing?.includes(key)
      ? problemOf(
          "42P01",
          `relation "quatilo.${quatiloTables[key]}" does not exist`,
        )
      : null;
  const unreachable = problemOf(
    "ECONNREFUSED",
    "connect ECONNREFUSED 127.0.0.1:1",
  );
  const read = async <T>(
    tables: readonly (keyof TableNames)[],
    answer: () => T,
  ): Promise<Read<T>> => {
    if (situation.unreachable) return failed(unreachable);
    const problem = tables.map(missing).find((found) => found !== null);
    return problem ? failed(problem) : ok(answer());
  };

  const part = (key: keyof TableNames, value: unknown) => {
    if (situation.unreachable) return `!${unreachable.kind}`;
    const problem = missing(key);
    return problem ? `!${problem.kind}` : JSON.stringify(value);
  };

  const column = (
    name: string,
    type: string,
    flags: Readonly<{ key?: boolean; identity?: boolean }> = {},
  ): TableColumn => ({
    name,
    type,
    key: flags.key === true,
    identity: flags.identity === true,
  });
  /** The seeded tables as PostgreSQL stores them, by their names in the schema. */
  const stored = (): ReadonlyMap<
    keyof TableNames,
    Readonly<{
      columns: readonly TableColumn[];
      rows: readonly Readonly<Record<string, unknown>>[];
    }>
  > => {
    const extraColumns = [
      ...new Set(
        seed.attempts.flatMap((attempt) => Object.keys(attempt.extra)),
      ),
    ];
    return new Map([
      [
        "facts",
        {
          columns: [
            column("order_number", "bigint", { key: true, identity: true }),
            column("id", "uuid"),
            column("type", "text"),
            column("version", "integer"),
            column("time", "timestamp with time zone"),
            column("producer", "text"),
            column("actor_kind", "text"),
            column("actor_id", "text"),
            column("artifact", "text"),
            column("artifact_version", "text"),
            column("flow_run", "text"),
            column("caused_by", "uuid"),
            column("payload", "jsonb"),
          ],
          rows: facts.map((fact) => ({
            order_number: fact.order,
            id: fact.id,
            type: fact.type,
            version: fact.version,
            time: fact.time,
            producer: fact.producer,
            actor_kind: fact.actorKind,
            actor_id: fact.actorId,
            artifact: fact.artifact,
            artifact_version: fact.artifactVersion,
            flow_run: fact.flowRun,
            caused_by: fact.causedBy,
            payload: fact.payload,
          })),
        },
      ],
      [
        "workItems",
        {
          columns: [
            column("seq", "bigint", { identity: true }),
            column("id", "uuid", { key: true }),
            column("type", "text"),
            column("producer", "text"),
            column("actor_id", "text"),
            column("artifact", "text"),
            column("flow_run", "text"),
            column("caused_by", "uuid"),
            column("payload", "jsonb"),
            column("enqueued_at", "timestamp with time zone"),
            column("state", "text"),
            column("attempt", "integer"),
            column("lease_ends_at", "timestamp with time zone"),
            column("failed_attempts", "integer"),
          ],
          rows: items.map((item) => ({
            seq: item.seq,
            id: item.id,
            type: item.type,
            producer: item.producer,
            actor_id: item.actorId,
            artifact: item.artifact,
            flow_run: item.flowRun,
            caused_by: item.causedBy,
            payload: item.payload,
            enqueued_at: item.enqueuedAt,
            state: item.state,
            attempt: item.attempt,
            lease_ends_at: item.leaseEndsAt,
            failed_attempts: item.failedAttempts,
          })),
        },
      ],
      [
        "workAttempts",
        {
          columns: [
            column("item_id", "uuid", { key: true }),
            column("attempt", "integer", { key: true }),
            column("claimed_at", "timestamp with time zone"),
            column("lease_ends_at", "timestamp with time zone"),
            column("ended_at", "timestamp with time zone"),
            column("ending", "text"),
            column("diagnostic", "text"),
            ...extraColumns.map((name) => column(name, "text")),
          ],
          rows: seed.attempts.map((attempt) => ({
            item_id: attempt.itemId,
            attempt: attempt.attempt,
            claimed_at: attempt.claimedAt,
            lease_ends_at: attempt.leaseEndsAt,
            ended_at: attempt.endedAt,
            ending: attempt.ending,
            diagnostic: attempt.diagnostic,
            ...attempt.extra,
          })),
        },
      ],
      [
        "contents",
        {
          columns: [
            column("hash", "text", { key: true }),
            column("bytes", "bytea"),
            column("size", "bigint"),
          ],
          rows: seed.contents.map((content) => ({
            hash: content.hash,
            bytes: content.bytes.length,
            size: String(content.bytes.length),
          })),
        },
      ],
      [
        "readerPositions",
        {
          columns: [
            column("reader", "text", { key: true }),
            column("last_order", "bigint"),
          ],
          rows: seed.readers.map((reader) => ({
            reader: reader.reader,
            last_order: reader.lastOrder,
          })),
        },
      ],
    ]);
  };
  const textOf = (value: unknown) =>
    value === null || value === undefined
      ? ""
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  const compare = (a: unknown, b: unknown) =>
    a === null || a === undefined
      ? b === null || b === undefined
        ? 0
        : -1
      : b === null || b === undefined
        ? 1
        : typeof a === "string" && typeof b === "string" && /^\d+$/.test(a + b)
          ? Number(BigInt(a) - BigInt(b))
          : typeof a === "number" && typeof b === "number"
            ? a - b
            : byText(textOf(a), textOf(b));

  const studio = seed.studio ?? {
    artifacts: [],
    flowRuns: [],
    steps: [],
    versions: [],
    files: [],
    fields: [],
    comments: [],
    reactions: [],
    library: [],
    actions: [],
  };
  const studioTables: readonly (keyof TableNames)[] = [
    "artifacts",
    "flowRuns",
    "steps",
    "versions",
    "versionFiles",
    "versionFields",
    "comments",
    "reactions",
    "artifactFiles",
    "artifactFileActions",
  ];
  const studioPart = () => {
    if (situation.unreachable) return `!${unreachable.kind}`;
    const problem = studioTables.map(missing).find((found) => found !== null);
    return problem ? `!${problem.kind}` : JSON.stringify(studio);
  };
  const comments = studio.comments.map((row, index) => ({
    ...row,
    seq: String(index + 1),
  }));
  const reactions = studio.reactions.map((row, index) => ({
    ...row,
    seq: String(index + 1),
  }));
  const actions = studio.actions.map((row, index) => ({
    ...row,
    seq: String(index + 1),
  }));
  const summaryOf = (row: StudioSeedArtifact): ArtifactSummary => {
    const runs = studio.flowRuns.filter((run) => run.artifact === row.id);
    const newest = runs.toSorted((a, b) => b.ordinal - a.ordinal)[0];
    const flow = (newest?.flow ?? {}) as {
      name?: unknown;
      steps?: readonly { name?: unknown }[];
    };
    const step = newest
      ? studio.steps.find(
          (s) => s.flowRun === newest.id && s.stepIndex === newest.currentStep,
        )
      : undefined;
    const library = studio.library.filter((file) => file.artifact === row.id);
    const stepName = newest ? flow.steps?.[newest.currentStep]?.name : null;
    return {
      ...row,
      flowName: typeof flow.name === "string" ? flow.name : null,
      flowRunState: newest?.state ?? null,
      stepName: typeof stepName === "string" ? stepName : null,
      stepState: step?.state ?? null,
      flowRuns: runs.length,
      files: library.length,
      considered: library.filter((file) => file.considered).length,
      libraryBytes: library.reduce((sum, file) => sum + file.size, 0),
      comments: comments.filter((comment) =>
        runs.some((run) => run.id === comment.flowRun),
      ).length,
    };
  };

  const orchestrator = seed.orchestrator ?? {
    executions: [],
    launches: [],
    launchFacts: [],
  };
  const orchestratorTables: readonly (keyof TableNames)[] = [
    "executionRuns",
    "managedLaunches",
    "launchFacts",
  ];
  const orchestratorPart = () => {
    if (situation.unreachable) return `!${unreachable.kind}`;
    const problem = orchestratorTables
      .map(missing)
      .find((found) => found !== null);
    return problem
      ? `!${problem.kind}`
      : JSON.stringify([
          orchestrator.executions.map((e) => [e.id, e.state, e.revision]),
          orchestrator.launches.map((l) => [l.id, l.stage, l.dueAt]),
          orchestrator.launchFacts.length,
        ]);
  };
  const titleOf = (id: string) =>
    missing("artifacts")
      ? null
      : (studio.artifacts.find((a) => a.id === id)?.title ?? null);
  const payloadField = (payload: unknown, key: string): unknown =>
    payload !== null && typeof payload === "object"
      ? (payload as Record<string, unknown>)[key]
      : undefined;

  return {
    stamp: async () =>
      [
        part("facts", facts),
        part("workItems", items),
        part("workAttempts", seed.attempts),
        part(
          "contents",
          seed.contents.map((content) => [content.hash, content.bytes.length]),
        ),
        part("readerPositions", seed.readers),
        studioPart(),
        orchestratorPart(),
      ].join("|"),

    status: () => read([], () => ({ now, readOnly: true, version: "fake" })),

    facts: (filter) =>
      read(["facts"], () => ({
        total: facts.length,
        lastOrder: facts.at(-1)?.order ?? null,
        facets: [
          ...Map.groupBy(facts, (fact) => `${fact.type}\u0000${fact.producer}`),
        ]
          .map(([, group]) => ({
            type: group[0]?.type ?? "",
            producer: group[0]?.producer ?? "",
            count: group.length,
          }))
          .toSorted(
            (a, b) => byText(a.type, b.type) || byText(a.producer, b.producer),
          ),
        rows: facts
          .filter(
            (fact) =>
              (filter.type === null || fact.type === filter.type) &&
              (filter.producer === null || fact.producer === filter.producer),
          )
          .toReversed()
          .slice(0, filter.limit),
      })),

    queue: async () => {
      const base = await read(["workItems", "workAttempts"], () => true);
      if (!base.ok) return base;
      const newest = items.toReversed().slice(0, queueItemLimit);
      const ids = newest.map((item) => item.id);
      const runFacts = await read(["facts"], () => {
        const attemptOf = (fact: FactRow): number | null => {
          const payload = fact.payload;
          if (payload === null || typeof payload !== "object") return null;
          if (Array.isArray(payload)) return null;
          const raw = (payload as Record<string, unknown>).attempt;
          const text =
            typeof raw === "number" || typeof raw === "string"
              ? String(raw)
              : "";
          return /^[0-9]{1,9}$/.test(text) ? Number(text) : null;
        };
        const field = (fact: FactRow | undefined, key: string): unknown =>
          (fact?.payload as Record<string, unknown> | undefined)?.[key];
        const asText = (value: unknown): string | null =>
          value === undefined || value === null
            ? null
            : typeof value === "object"
              ? JSON.stringify(value)
              : String(value);
        const own = facts.filter(
          (fact) =>
            fact.causedBy !== null &&
            ids.includes(fact.causedBy) &&
            attemptOf(fact) !== null,
        );
        return [
          ...Map.groupBy(own, (fact) => `${fact.causedBy}#${attemptOf(fact)}`),
        ]
          .map(([, group]): RunFactsRow => {
            const first = group[0] as FactRow;
            const last = (type: string) =>
              group.findLast((fact) => fact.type === type);
            const starter = group.find(
              (fact) => fact.type !== "run.attempt-ended",
            );
            return {
              itemId: first.causedBy as string,
              attempt: attemptOf(first) as number,
              place: asText(field(last("run.place-taken"), "place")),
              actor: starter ? `${starter.actorKind}:${starter.actorId}` : null,
              ended: last("run.attempt-ended")?.payload ?? null,
              evidence: asText(field(last("run.evidence-stored"), "evidence")),
              problems: field(last("run.refused"), "problems") ?? null,
              fallback: last("run.model-fallback")?.payload ?? null,
              steps: group.map((fact) => ({
                type: fact.type,
                time: fact.time,
              })),
            };
          })
          .toSorted(
            (a, b) => byText(a.itemId, b.itemId) || a.attempt - b.attempt,
          );
      });
      return ok({
        states: [...Map.groupBy(items, (item) => item.state)]
          .map(([state, group]) => ({ state, count: group.length }))
          .toSorted((a, b) => byText(a.state, b.state)),
        items: newest,
        attempts: seed.attempts
          .filter((attempt) => ids.includes(attempt.itemId))
          .toSorted(
            (a, b) => byText(a.itemId, b.itemId) || a.attempt - b.attempt,
          ),
        runFacts,
      });
    },

    contents: async () => {
      const base = await read(["contents"], () => true);
      if (!base.ok) return base;
      const citations = await read(["facts", "workItems"], () => true);
      const plain = seed.contents.map(
        (content): ContentRow => ({
          hash: content.hash,
          size: content.bytes.length,
          maybeText: !content.bytes.subarray(0, 8192).includes(0),
          firstSeen: null,
          path: null,
        }),
      );
      const rows = citations.ok
        ? plain
            .map((row): ContentRow => {
              const cites = [
                ...facts.map((fact) => ({
                  time: fact.time,
                  payload: fact.payload,
                })),
                ...items.map((item) => ({
                  time: item.enqueuedAt,
                  payload: item.payload,
                })),
              ]
                .filter((cite) =>
                  JSON.stringify(cite.payload).includes(row.hash),
                )
                .toSorted((a, b) => byText(a.time, b.time));
              return {
                ...row,
                firstSeen: cites[0]?.time ?? null,
                path:
                  cites
                    .map((cite) => pathFor(cite.payload, row.hash))
                    .find((path) => path !== null) ?? null,
              };
            })
            .toSorted(
              (a, b) =>
                (a.firstSeen === null ? 1 : 0) -
                  (b.firstSeen === null ? 1 : 0) ||
                byText(b.firstSeen ?? "", a.firstSeen ?? "") ||
                byText(a.hash, b.hash),
            )
        : plain.toSorted((a, b) => byText(a.hash, b.hash));
      return ok({
        total: seed.contents.length,
        bytes: seed.contents.reduce(
          (sum, content) => sum + content.bytes.length,
          0,
        ),
        rows: rows.slice(0, contentLimit),
        citations: citations.ok ? null : citations.problem,
      });
    },

    content: (hash, maxBytes) =>
      read(["contents"], () => {
        const found = seed.contents.find((content) => content.hash === hash);
        return found === undefined
          ? null
          : { size: found.bytes.length, head: found.bytes.slice(0, maxBytes) };
      }),

    readers: () =>
      read(["readerPositions"], () =>
        seed.readers.toSorted((a, b) => byText(a.reader, b.reader)),
      ),

    artifacts: () =>
      read(studioTables, () => ({
        total: studio.artifacts.length,
        archived: studio.artifacts.filter((row) => row.archivedAt !== null)
          .length,
        rows: studio.artifacts
          .toSorted(
            (a, b) =>
              byText(b.updatedAt ?? b.createdAt, a.updatedAt ?? a.createdAt) ||
              byText(a.id, b.id),
          )
          .slice(0, artifactListLimit)
          .map(summaryOf),
      })),

    artifact: (id) =>
      read(studioTables, (): ArtifactRead | null => {
        const row = studio.artifacts.find((each) => each.id === id);
        if (row === undefined) return null;
        const runs = studio.flowRuns.filter((run) => run.artifact === id);
        const ofRun = (each: { flowRun: string }) =>
          runs.some((run) => run.id === each.flowRun);
        const newest = <T extends { seq: string }>(rows: readonly T[]) =>
          rows
            .toSorted((a, b) => Number(b.seq) - Number(a.seq))
            .slice(0, artifactDetailLimit);
        return {
          artifact: summaryOf(row),
          flowRuns: runs
            .toSorted((a, b) => a.ordinal - b.ordinal)
            .map(({ artifact: _, ...run }) => run),
          steps: studio.steps.filter(ofRun),
          versions: studio.versions.filter(ofRun),
          files: studio.files.filter(ofRun),
          fields: studio.fields.filter(ofRun),
          comments: newest(comments.filter(ofRun)),
          reactions: newest(reactions.filter(ofRun)),
          library: studio.library
            .filter((file) => file.artifact === id)
            .toSorted((a, b) => byText(a.name, b.name) || byText(a.id, b.id))
            .map(({ artifact: _, ...file }) => file),
          actions: newest(
            actions
              .filter((action) => action.artifact === id)
              .map(({ artifact: _, ...action }) => action),
          ),
        };
      }),

    executions: () =>
      read(["executionRuns", "facts"], (): ExecutionsRead => {
        const rows = orchestrator.executions
          .toSorted(
            (a, b) => byText(b.startedAt, a.startedAt) || byText(a.id, b.id),
          )
          .slice(0, executionListLimit);
        const ids = rows.map((row) => row.id);
        return {
          total: orchestrator.executions.length,
          rows: rows.map((row) => ({
            ...row,
            artifactTitle: titleOf(row.artifact),
          })),
          facts: facts
            .filter(
              (fact) =>
                (executionFactTypes as readonly string[]).includes(fact.type) &&
                ids.includes(
                  String(payloadField(fact.payload, "executionRun")),
                ),
            )
            .toReversed()
            .slice(0, executionFactLimit)
            .map((fact) => ({
              order: fact.order,
              id: fact.id,
              type: fact.type,
              time: fact.time,
              actorKind: fact.actorKind,
              actorId: fact.actorId,
              executionRun: String(payloadField(fact.payload, "executionRun")),
              payload: fact.payload,
            })),
        };
      }),

    launches: () =>
      read(
        ["managedLaunches", "executionRuns", "launchFacts", "facts"],
        (): LaunchesRead => {
          const rows = orchestrator.launches
            .toSorted((a, b) =>
              Number(BigInt(b.admissionOrder) - BigInt(a.admissionOrder)),
            )
            .slice(0, launchListLimit);
          const ids = rows.map((row) => row.id);
          const artifactOf = (document: unknown) =>
            String(payloadField(document, "artifact") ?? "");
          return {
            rows: rows.map((row) => ({
              ...row,
              rollout:
                payloadField(
                  orchestrator.executions.find((e) => e.id === row.id)
                    ?.document,
                  "rollout",
                ) ?? null,
              artifactTitle: titleOf(artifactOf(row.document)),
            })),
            facts: orchestrator.launchFacts
              .map((fact, index) => ({ ...fact, sequence: String(index + 1) }))
              .filter((fact) => ids.includes(fact.launch))
              .toReversed()
              .slice(0, launchFactLimit),
            decisions: facts
              .filter((fact) => fact.type === "launch.decision-requested")
              .toReversed()
              .slice(0, decisionLimit)
              .map((fact) => ({
                order: fact.order,
                id: fact.id,
                time: fact.time,
                person: fact.actorId,
                payload: fact.payload,
              })),
          };
        },
      ),

    tables: () =>
      read([], () =>
        [...stored()]
          .map(
            ([key, table]): TableInfo => ({
              name: quatiloTables[key],
              rows: table.rows.length,
              bytes: 0,
              problem: null,
            }),
          )
          .toSorted((a, b) => byText(a.name, b.name)),
      ),

    table: (query) =>
      read([], () => {
        const found = [...stored()].find(
          ([key]) => quatiloTables[key] === query.name,
        );
        if (found === undefined) return null;
        const [, table] = found;
        const order = orderColumnsOf(table.columns);
        const plan = searchPlanOf(table.columns, query.search);
        const words = query.search.toLowerCase();
        const kept = table.rows.filter((row) =>
          plan.kind === "all"
            ? true
            : plan.kind === "none"
              ? false
              : plan.columns
                  .map((each) => textOf(row[each.name]))
                  .join(" ")
                  .toLowerCase()
                  .includes(words),
        );
        const sorted = kept.toSorted((a, b) => {
          for (const name of sortColumnsOf(table.columns)) {
            const result = compare(b[name], a[name]);
            if (result !== 0) return result;
          }
          return 0;
        });
        return {
          name: query.name,
          columns: table.columns,
          order,
          rows: sorted.slice(query.offset, query.offset + tablePageLimit),
          total: kept.length,
          offset: query.offset,
          limit: tablePageLimit,
        };
      }),
  };
}
