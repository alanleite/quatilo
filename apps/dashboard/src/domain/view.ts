// What the page decides from the timeline as a person explores it: which runs
// a filter keeps, the four tiles of a time window and the ticks of the time
// axis. The page passes the time; nothing here reads a clock.
import type { FactRow, WorkItemRow } from "./rows.ts";
import { type StudioNames, type StudioStory, shortId } from "./studio-facts.ts";
import type { RunState, TimelineRun } from "./timeline.ts";

export type TimelineFilter = Readonly<{
  states: readonly RunState[];
  groups: readonly string[];
  skill: string | null;
  flowRun: string | null;
  artifact: string | null;
  query: string;
}>;

export const noFilter: TimelineFilter = {
  states: [],
  groups: [],
  skill: null,
  flowRun: null,
  artifact: null,
  query: "",
};

/** Lowercase without accents, so "resume" finds "Résumé" and "RESUME". */
export const searchable = (value: string): string =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export const isFiltering = (filter: TimelineFilter): boolean =>
  filter.states.length > 0 ||
  filter.groups.length > 0 ||
  filter.skill !== null ||
  filter.flowRun !== null ||
  filter.artifact !== null ||
  searchable(filter.query) !== "";

/** Whether a run passes every part of the filter; an empty part passes all. */
export function matches(run: TimelineRun, filter: TimelineFilter): boolean {
  if (filter.states.length > 0 && !filter.states.includes(run.state))
    return false;
  if (filter.groups.length > 0 && !filter.groups.includes(run.group))
    return false;
  if (filter.skill !== null && run.skill !== filter.skill) return false;
  if (filter.flowRun !== null && run.flowRun !== filter.flowRun) return false;
  if (filter.artifact !== null && run.artifact !== filter.artifact)
    return false;
  const query = searchable(filter.query);
  if (query === "") return true;
  return [run.name, run.itemId, run.flowRun ?? "", run.artifact ?? ""].some(
    (field) => searchable(field).includes(query),
  );
}

/**
 * Whether a fact passes the filter: through its run when the board has one,
 * else by its own flow run, artifact and words; a search also finds it by its
 * own words; a fact with no run never passes a state, Runner or skill filter.
 */
export function factMatches(
  fact: FactRow,
  run: TimelineRun | undefined,
  story: StudioStory | null,
  filter: TimelineFilter,
): boolean {
  const query = searchable(filter.query);
  if (run !== undefined) {
    if (!matches(run, { ...filter, query: "" })) return false;
    if (query === "" || matches(run, filter)) return true;
  } else {
    if (filter.states.length > 0 || filter.groups.length > 0) return false;
    if (filter.skill !== null) return false;
    if (filter.flowRun !== null && fact.flowRun !== filter.flowRun)
      return false;
    if (filter.artifact !== null && fact.artifact !== filter.artifact)
      return false;
    if (query === "") return true;
  }
  return [
    fact.type,
    fact.flowRun ?? "",
    fact.artifact ?? "",
    fact.causedBy ?? "",
    story?.text ?? "",
    story?.subject ?? "",
  ].some((field) => searchable(field).includes(query));
}

export type FilterOption = Readonly<{ id: string; label: string }>;

/**
 * The flow runs and artifacts the filters offer, from the runs and facts on
 * the board, newest first: a flow run as "<flow> · <short id>", an artifact as
 * "<short id> · <its flows>".
 */
export function filterOptions(
  runs: readonly TimelineRun[],
  facts: readonly FactRow[],
  names: StudioNames,
): Readonly<{
  flowRuns: readonly FilterOption[];
  artifacts: readonly FilterOption[];
}> {
  const seen = [
    ...runs.map((run) => ({
      at: run.start,
      flowRun: run.flowRun,
      artifact: run.artifact,
      label: run.label,
    })),
    ...facts.map((fact) => ({
      at: fact.time,
      flowRun: fact.flowRun,
      artifact: fact.artifact,
      label: null,
    })),
  ].toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at) || 0);
  const flowOf = (flowRun: string) =>
    names.flows.get(flowRun) ??
    seen.find((s) => s.flowRun === flowRun && s.label !== null)?.label ??
    "flow run";
  const flowRuns = [
    ...new Set(seen.flatMap((s) => (s.flowRun === null ? [] : [s.flowRun]))),
  ];
  const artifacts = [
    ...new Set(seen.flatMap((s) => (s.artifact === null ? [] : [s.artifact]))),
  ];
  return {
    flowRuns: flowRuns.map((id) => ({
      id,
      label: `${flowOf(id)} · ${shortId(id)}`,
    })),
    artifacts: artifacts.map((id) => {
      const flows = [
        ...new Set(
          seen
            .filter((s) => s.artifact === id && s.flowRun !== null)
            .map((s) => flowOf(s.flowRun as string)),
        ),
      ].toReversed();
      return {
        id,
        label: `${shortId(id)}${flows.length > 0 ? ` · ${flows.join(", ")}` : ""}`,
      };
    }),
  };
}

export type GroupLoad = Readonly<{
  group: string;
  running: number;
  lanes: number;
}>;

export type Tiles = Readonly<{
  running: number;
  lanes: number;
  byGroup: readonly GroupLoad[];
  waiting: number;
  /** Milliseconds since the oldest waiting item was enqueued. */
  oldestWaitingMs: number | null;
  completed: number;
  averageMs: number | null;
  failed: number;
  retried: number;
  /** Items whose last attempt in the window failed for good. */
  givenUp: number;
  /** Retries taken by another Runner than the attempt before. */
  failovers: number;
}>;

const ms = (iso: string) => Date.parse(iso);

/** The tiles for the window that ends at `now` and lasts `windowMs`. */
export function tilesOf(
  runs: readonly TimelineRun[],
  groups: readonly Readonly<{ id: string; lanes: number }>[],
  items: readonly WorkItemRow[],
  now: number,
  windowMs: number,
): Tiles {
  const from = now - windowMs;
  const endedInWindow = runs.filter(
    (run) => run.end !== null && ms(run.end) >= from && ms(run.end) <= now,
  );
  const running = runs.filter((run) => run.state === "running");
  const completed = endedInWindow.filter((run) => run.state === "completed");
  const failed = endedInWindow.filter((run) => run.state === "failed");
  const waiting = items.filter((item) => item.state === "waiting");
  const byKey = new Map(runs.map((run) => [run.key, run]));
  const failovers = runs.filter((run) => {
    if (run.attempt < 2 || ms(run.start) < from) return false;
    const before = byKey.get(`${run.itemId}#${run.attempt - 1}`);
    return before !== undefined && before.group !== run.group;
  }).length;
  return {
    running: running.length,
    lanes: groups.reduce((sum, group) => sum + group.lanes, 0),
    byGroup: groups.map((group) => ({
      group: group.id,
      running: running.filter((run) => run.group === group.id).length,
      lanes: group.lanes,
    })),
    waiting: waiting.length,
    oldestWaitingMs:
      waiting.length === 0
        ? null
        : Math.max(
            0,
            now - Math.min(...waiting.map((item) => ms(item.enqueuedAt))),
          ),
    completed: completed.length,
    averageMs:
      completed.length === 0
        ? null
        : completed.reduce(
            (sum, run) => sum + (ms(run.end as string) - ms(run.start)),
            0,
          ) / completed.length,
    failed: failed.length,
    retried: endedInWindow.filter((run) => run.state === "retried").length,
    givenUp: new Set(failed.map((run) => run.itemId)).size,
    failovers,
  };
}

export type Tick = Readonly<{ time: number; major: boolean }>;

/** Tick steps, in milliseconds, from one second to six hours. */
export const tickSteps: readonly number[] = [
  1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600,
].map((seconds) => seconds * 1000);

/**
 * The ticks between `from` and `to` on an axis `width` pixels wide, at least
 * `minPx` apart, on round local times: `offsetMs` is the local time minus UTC.
 * Every fifth or sixth tick, on a rounder time, is major.
 */
export function ticksOf(
  from: number,
  to: number,
  width: number,
  minPx: number,
  offsetMs: number,
): Readonly<{ step: number; ticks: readonly Tick[] }> {
  const span = Math.max(1, to - from);
  const step =
    tickSteps.find((candidate) => (candidate / span) * width >= minPx) ??
    (tickSteps.at(-1) as number);
  const majorEvery = step * (step < 60_000 ? 6 : step < 3_600_000 ? 5 : 4);
  const first = Math.ceil((from + offsetMs) / step) * step - offsetMs;
  const count = Math.max(0, Math.floor((to - first) / step) + 1);
  return {
    step,
    ticks: Array.from({ length: Math.min(count, 500) }, (_, index) => {
      const time = first + index * step;
      return { time, major: (time + offsetMs) % majorEvery === 0 };
    }),
  };
}
