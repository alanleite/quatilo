// The runs timeline: one bar per attempt, laid out in lanes inside a group per
// Runner, with links from each attempt to the one that retried it. Who held an
// attempt comes only from the database: a column of the attempt naming who
// claimed it, the holder the fact that ends it names, or the `runner/<name>`
// actor of its facts. While none of them exists every attempt sits in one
// group, "Runner", in lanes by the place each run took.
import {
  fallbackLabel,
  friendlyName,
  instructionsOf,
  modelOf,
  skillOf,
} from "./names.ts";
import type { AttemptRow, RunFactsRow, StepRow, WorkItemRow } from "./rows.ts";

export type RunState = "running" | "completed" | "retried" | "failed";

export type FileRef = Readonly<{
  path: string;
  hash: string;
  size: number | null;
}>;

/** A run whose main session moved to the workspace's fallback model. */
export type RunFallback = Readonly<{
  /** The reason as the Runner wrote it, such as `usage-limit`. */
  reason: string;
  /** What the page shows: the reason in words, then the models it moved between when known. */
  text: string;
}>;

export type TimelineRun = Readonly<{
  /** `<item id>#<attempt>`. */
  key: string;
  itemId: string;
  attempt: number;
  /** How many attempts of the item the board read. */
  attempts: number;
  name: string;
  label: string;
  ordinal: number;
  skill: string | null;
  /** The model the session ran on, from the result's `ran`, else the request's. */
  model: string | null;
  /** Set when the run fell back, from the result's `ran` or its `run.model-fallback` fact. */
  fallback: RunFallback | null;
  instructions: string | null;
  flowRun: string | null;
  artifact: string | null;
  itemState: string;
  group: string;
  /** The Runner's name, when the database says it. */
  holder: string | null;
  /** The place the run took, as the Runner recorded it. */
  place: string | null;
  lane: number;
  start: string;
  end: string | null;
  leaseEndsAt: string;
  /** Still unended while its lease already ran out. */
  leaseExpired: boolean;
  state: RunState;
  ending: string | null;
  diagnostic: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  durationMs: number | null;
  outputs: readonly FileRef[];
  inputs: readonly FileRef[];
  evidence: readonly FileRef[];
  problems: readonly string[];
  steps: readonly StepRow[];
}>;

export type TimelineGroup = Readonly<{
  id: string;
  name: string;
  lanes: number;
}>;

export type RetryLink = Readonly<{
  from: string;
  to: string;
  crossGroup: boolean;
}>;

export type Timeline = Readonly<{
  runs: readonly TimelineRun[];
  groups: readonly TimelineGroup[];
  links: readonly RetryLink[];
  /** True once at least one attempt names its Runner. */
  byRunner: boolean;
}>;

export type TimelineInput = Readonly<{
  items: readonly WorkItemRow[];
  attempts: readonly AttemptRow[];
  runFacts: readonly RunFactsRow[];
  /** Content sizes by hash, for the files a run cites. */
  sizes: ReadonlyMap<string, number>;
  now: string;
}>;

/** The group of attempts whose Runner the database does not name. */
export const unnamedGroup = "runner";

/**
 * A run shorter than this, such as a refusal before any place, is a marker:
 * it sits in the first lane free at its start and keeps no lane busy.
 */
export const markerMs = 250;

const record = (value: unknown): Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const numberOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const textOrNull = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

/** The model the result says ran, or null when it says nothing. */
export const ranModelOf = (result: unknown): string | null =>
  textOrNull(record(record(result).ran).model);

/**
 * Whether a run fell back, and why: the reason of the result's `ran` when it
 * has one, else the reason of its `run.model-fallback` fact, so a run still
 * running, or ended with no result, shows it too.
 */
export function fallbackOf(result: unknown, fact: unknown): RunFallback | null {
  const ran = record(record(result).ran);
  const moved = record(fact);
  const reason = textOrNull(ran.fallback) ?? textOrNull(moved.reason);
  if (reason === null) return null;
  const from = textOrNull(record(moved.from).model);
  const to =
    textOrNull(record(moved.to).model) ??
    (textOrNull(ran.fallback) === null ? null : textOrNull(ran.model));
  const models =
    from !== null && to !== null
      ? ` · ${from} → ${to}`
      : to !== null
        ? ` · to ${to}`
        : "";
  return { reason, text: `${fallbackLabel(reason)}${models}` };
}

const holderKey = /claim|holder|runner/i;
const runnerName = /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:[/#@:].*)?$/;

/** A Runner name in a value: a name, `name/instance`, or `{ name }`. */
function nameIn(value: unknown): string | null {
  if (typeof value === "string")
    return runnerName.exec(value.trim())?.[1] ?? null;
  const name = record(value).name;
  return typeof name === "string" ? nameIn(name) : null;
}

/** The first Runner name under a key that says who claimed or held. */
function holderInRecord(value: unknown): string | null {
  const entries = Object.entries(record(value))
    .filter(([key]) => holderKey.test(key))
    .toSorted(
      ([a], [b]) =>
        Number(/name/i.test(b)) - Number(/name/i.test(a)) ||
        (a < b ? -1 : a > b ? 1 : 0),
    );
  for (const [, found] of entries) {
    const name = nameIn(found);
    if (name !== null) return name;
  }
  return null;
}

/**
 * Who held an attempt, from the most direct source the database has: the
 * attempt's own column, the holder the ending fact names, then the actor
 * `component:runner/<name>` of its facts.
 */
export function holderOf(
  extra: Readonly<Record<string, unknown>>,
  ended: unknown,
  actor: string | null,
): string | null {
  return (
    holderInRecord(extra) ??
    holderInRecord(ended) ??
    (actor === null
      ? null
      : nameIn(/^component:runner\/(.+)$/.exec(actor)?.[1]))
  );
}

/** Running until it ends; an unsuccessful end is retried when the item went on. */
export function stateOf(
  attempt: AttemptRow,
  laterAttempt: boolean,
  itemState: string,
): RunState {
  if (attempt.endedAt === null) return "running";
  if (attempt.ending === "completed") return "completed";
  return laterAttempt || itemState === "waiting" || itemState === "claimed"
    ? "retried"
    : "failed";
}

const filesOf = (
  value: unknown,
  sizes: ReadonlyMap<string, number>,
): readonly FileRef[] =>
  (Array.isArray(value) ? value : []).flatMap((entry): FileRef[] => {
    const file = record(entry);
    return typeof file.path === "string" && typeof file.hash === "string"
      ? [
          {
            path: file.path,
            hash: file.hash,
            size: numberOrNull(file.size) ?? sizes.get(file.hash) ?? null,
          },
        ]
      : [];
  });

const inputsOf = (
  payload: unknown,
  sizes: ReadonlyMap<string, number>,
): readonly FileRef[] =>
  (Array.isArray(record(payload).versions)
    ? (record(payload).versions as unknown[])
    : []
  ).flatMap((version) => filesOf(record(version).files, sizes));

export type Span = Readonly<{
  key: string;
  group: string;
  place: string | null;
  start: number;
  end: number;
}>;

/**
 * Lanes for spans inside each group: a span takes the lane of its place when
 * that lane is free, else the first free lane, else a new one; a marker takes
 * the first free lane, or the next new one, and keeps it free. Spans are placed by
 * start, then key, so the layout does not depend on input order.
 */
export function packLanes(spans: readonly Span[]): ReadonlyMap<string, number> {
  const ordered = spans.toSorted(
    (a, b) => a.start - b.start || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
  const placed = ordered.reduce(
    (state, span) => {
      const ends = state.ends.get(span.group) ?? [];
      const free = (lane: number) => (ends[lane] ?? -Infinity) <= span.start;
      const firstFree = ends.findIndex((_, lane) => free(lane));
      if (span.end - span.start < markerMs)
        return {
          ends: state.ends,
          lanes: new Map([
            ...state.lanes,
            [span.key, firstFree >= 0 ? firstFree : ends.length],
          ]),
        };
      const end = span.end;
      const wanted = /^\d+$/.test(span.place ?? "") ? Number(span.place) : null;
      const lane =
        wanted !== null && free(wanted)
          ? wanted
          : firstFree >= 0
            ? firstFree
            : ends.length;
      const length = Math.max(ends.length, lane + 1);
      const nextEnds = Array.from({ length }, (_, index) =>
        index === lane ? end : (ends[index] ?? -Infinity),
      );
      return {
        ends: new Map([...state.ends, [span.group, nextEnds]]),
        lanes: new Map([...state.lanes, [span.key, lane]]),
      };
    },
    {
      ends: new Map<string, readonly number[]>(),
      lanes: new Map<string, number>(),
    },
  );
  return placed.lanes;
}

const groupName = (id: string, byRunner: boolean): string =>
  id === unnamedGroup
    ? byRunner
      ? "Unnamed Runner"
      : "Runner"
    : id.charAt(0).toUpperCase() + id.slice(1);

/** The board's attempts as a timeline, judged against the database's clock. */
export function timelineOf(input: TimelineInput): Timeline {
  const now = Date.parse(input.now);
  const items = new Map(input.items.map((item) => [item.id, item]));
  const facts = new Map(
    input.runFacts.map((row) => [`${row.itemId}#${row.attempt}`, row]),
  );
  const attempts = input.attempts.filter((attempt) =>
    items.has(attempt.itemId),
  );
  const byItem = Map.groupBy(attempts, (attempt) => attempt.itemId);

  const draft = attempts.map((attempt) => {
    const item = items.get(attempt.itemId) as WorkItemRow;
    const key = `${attempt.itemId}#${attempt.attempt}`;
    const own = facts.get(key);
    const siblings = byItem.get(attempt.itemId) ?? [];
    const ended = record(own?.ended);
    const result = record(ended.result);
    const usage = record(result.usage);
    const evidenceHash =
      own?.evidence ??
      (typeof record(result.evidence).messages === "string"
        ? (record(result.evidence).messages as string)
        : null);
    const skill = skillOf(item.payload);
    const name = friendlyName(skill, item.type, item.flowOrdinal);
    const problems = Array.isArray(own?.problems)
      ? (own.problems as unknown[]).map(String)
      : [];
    return {
      key,
      itemId: attempt.itemId,
      attempt: attempt.attempt,
      attempts: siblings.length,
      name: name.name,
      label: name.label,
      ordinal: name.ordinal,
      skill,
      model: ranModelOf(result) ?? modelOf(item.payload),
      fallback: fallbackOf(result, own?.fallback ?? null),
      instructions: instructionsOf(item.payload),
      flowRun: item.flowRun,
      artifact: item.artifact,
      itemState: item.state,
      holder: holderOf(attempt.extra, own?.ended ?? null, own?.actor ?? null),
      place: own?.place ?? null,
      start: attempt.claimedAt,
      end: attempt.endedAt,
      leaseEndsAt: attempt.leaseEndsAt,
      leaseExpired:
        attempt.endedAt === null && Date.parse(attempt.leaseEndsAt) <= now,
      state: stateOf(
        attempt,
        siblings.some((other) => other.attempt > attempt.attempt),
        item.state,
      ),
      ending: attempt.ending,
      diagnostic:
        attempt.diagnostic ??
        (typeof result.diagnostic === "string" ? result.diagnostic : null),
      inputTokens: numberOrNull(usage.inputTokens),
      outputTokens: numberOrNull(usage.outputTokens),
      durationMs: numberOrNull(result.durationMs),
      outputs: filesOf(record(result.output).files, input.sizes),
      inputs: inputsOf(item.payload, input.sizes),
      evidence:
        evidenceHash === null
          ? []
          : [
              {
                path: "evidence/messages.json",
                hash: evidenceHash,
                size: input.sizes.get(evidenceHash) ?? null,
              },
            ],
      problems,
      steps: own?.steps ?? [],
    };
  });

  const byRunner = draft.some((run) => run.holder !== null);
  const grouped = draft.map((run) => ({
    ...run,
    group: run.holder ?? unnamedGroup,
  }));
  const lanes = packLanes(
    grouped.map((run) => ({
      key: run.key,
      group: run.group,
      place: run.place,
      start: Date.parse(run.start),
      end:
        run.end === null
          ? Math.max(now, Date.parse(run.start))
          : Date.parse(run.end),
    })),
  );
  const runs: readonly TimelineRun[] = grouped
    .map((run) => ({ ...run, lane: lanes.get(run.key) ?? 0 }))
    .toSorted(
      (a, b) =>
        Date.parse(a.start) - Date.parse(b.start) ||
        (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
    );

  const groupIds = [...new Set(runs.map((run) => run.group))].toSorted(
    (a, b) =>
      Number(a === unnamedGroup) - Number(b === unnamedGroup) ||
      (a < b ? -1 : a > b ? 1 : 0),
  );
  const groups = (groupIds.length ? groupIds : [unnamedGroup]).map(
    (id): TimelineGroup => {
      const members = runs.filter((run) => run.group === id);
      const places = members
        .map((run) => run.place)
        .filter((place): place is string => /^\d+$/.test(place ?? ""))
        .map(Number);
      return {
        id,
        name: groupName(id, byRunner),
        lanes: Math.max(
          1,
          ...members.map((run) => run.lane + 1),
          ...places.map((place) => place + 1),
        ),
      };
    },
  );

  const links = [...Map.groupBy(runs, (run) => run.itemId).values()].flatMap(
    (own) => {
      const ordered = own.toSorted((a, b) => a.attempt - b.attempt);
      return ordered.slice(1).map((to, index): RetryLink => {
        const from = ordered[index] as TimelineRun;
        return {
          from: from.key,
          to: to.key,
          crossGroup: from.group !== to.group,
        };
      });
    },
  );

  return { runs, groups, links, byRunner };
}
