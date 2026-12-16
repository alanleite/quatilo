// The versioned artifact list as the app uses it (specs/070-studio-web-parity):
// the filters a person chooses and their place in the address, the query
// they send, pages without repeats, what a collection signal does, rows of
// summaries, and Home's waiting work and progress from summaries. Studio
// decides what each list holds; nothing here knows a flow or a step by name.
import type {
  ArchiveFilter,
  ArtifactEvent,
  ArtifactPage,
  ArtifactSummary,
  ListQuery,
  Step,
} from "./api.ts";
import { executionProgress } from "./artifact-events.ts";
import { stateLabel, stateTone, type Tone } from "./artifacts.ts";
import { type OpenCandidate, type OpenItem, ruleProgress } from "./cycle.ts";
import type { Navigation } from "./navigation.ts";

/** How far back "Changed since" looks. */
export type ChangedWindow = "any" | "24h" | "7d" | "30d";

export const changedWindows: readonly Readonly<{
  id: ChangedWindow;
  label: string;
}>[] = [
  { id: "any", label: "Any time" },
  { id: "24h", label: "Last 24 hours" },
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
];

export const archiveChoices: readonly Readonly<{
  id: ArchiveFilter;
  label: string;
}>[] = [
  { id: "active", label: "Active" },
  { id: "archived", label: "Archived" },
  { id: "all", label: "All" },
];

export type ListFilters = Readonly<{
  archive: ArchiveFilter;
  flow: string | null;
  /** Only with a flow. */
  step: string | null;
  needsMe: boolean;
  /** Only artifacts with an unresolved stopped execution. */
  stopped: boolean;
  changed: ChangedWindow;
}>;

export const allActive: ListFilters = {
  archive: "active",
  flow: null,
  step: null,
  needsMe: false,
  stopped: false,
  changed: "any",
};

const hour = 3_600_000;
const windowMs: Readonly<Record<Exclude<ChangedWindow, "any">, number>> = {
  "24h": 24 * hour,
  "7d": 7 * 24 * hour,
  "30d": 30 * 24 * hour,
};

/** The instant a window starts, from the person's clock; none for any time. */
export const sinceOf = (
  changed: ChangedWindow,
  now: number,
): string | undefined =>
  changed === "any"
    ? undefined
    : new Date(now - windowMs[changed]).toISOString();

/** What the filters ask Studio, with the instant fixed when the first page was read. */
export function listQuery(
  filters: ListFilters,
  since: string | undefined,
  limit: number,
): ListQuery {
  return {
    ...(filters.archive === "active" ? {} : { archive: filters.archive }),
    ...(filters.flow === null ? {} : { flow: filters.flow }),
    ...(filters.flow !== null && filters.step !== null
      ? { step: filters.step }
      : {}),
    ...(filters.needsMe ? { needsMe: true } : {}),
    ...(filters.stopped ? { executionStopped: true } : {}),
    ...(since === undefined ? {} : { updatedSince: since }),
    limit,
  };
}

const archives: readonly string[] = ["active", "archived", "all"];
const windows: readonly string[] = ["any", "24h", "7d", "30d"];

/** The filters of an address's query, such as `archive=archived&flow=f`; anything unknown reads as its default. */
export function filtersFromSearch(search: string): ListFilters {
  const params = new URLSearchParams(search.replace(/^\?/, ""));
  const text = (name: string) => {
    const value = params.get(name);
    return value === null || value.trim() === "" ? null : value;
  };
  const archive = text("archive") ?? "active";
  const changed = text("changed") ?? "any";
  const flow = text("flow");
  return {
    archive: archives.includes(archive) ? (archive as ArchiveFilter) : "active",
    flow,
    step: flow === null ? null : text("step"),
    needsMe: params.get("needsMe") === "true",
    stopped: params.get("stopped") === "true",
    changed: windows.includes(changed) ? (changed as ChangedWindow) : "any",
  };
}

/** The address query of the filters, only what differs from the default: empty or `?…`. */
export function filtersSearch(filters: ListFilters): string {
  const entries: readonly (readonly [string, string])[] = [
    ...(filters.archive === "active"
      ? []
      : [["archive", filters.archive] as const]),
    ...(filters.flow === null ? [] : [["flow", filters.flow] as const]),
    ...(filters.flow !== null && filters.step !== null
      ? [["step", filters.step] as const]
      : []),
    ...(filters.needsMe ? [["needsMe", "true"] as const] : []),
    ...(filters.stopped ? [["stopped", "true"] as const] : []),
    ...(filters.changed === "any"
      ? []
      : [["changed", filters.changed] as const]),
  ];
  const text = new URLSearchParams(
    entries.map(([key, value]) => [key, value]),
  ).toString();
  return text === "" ? "" : `?${text}`;
}

/** Choosing a flow clears the step, which belongs to the flow chosen before. */
export const withFlow = (
  filters: ListFilters,
  flow: string | null,
): ListFilters => ({
  ...filters,
  flow,
  step: flow === filters.flow ? filters.step : null,
});

/** The rows shown with the next page after them, without an artifact already shown. */
export function appendPage(
  shown: readonly ArtifactSummary[],
  page: ArtifactPage,
): readonly ArtifactSummary[] {
  const ids = new Set(shown.map((a) => a.id));
  return [...shown, ...page.artifacts.filter((a) => !ids.has(a.id))];
}

/** On a collection signal: read again a list of one page, or say that a longer list changed. */
export const onListSignal = (pages: number): "read" | "notify" =>
  pages <= 1 ? "read" : "notify";

/** A summary's name: Studio's title, the one the app knows, or its flow and short id. */
export function summaryName(
  summary: ArtifactSummary,
  known: string | null,
): string {
  if (summary.title?.trim()) return summary.title;
  if (known?.trim()) return known;
  const short = summary.id.slice(0, 8);
  return summary.flowRun === null
    ? short
    : `${summary.flowRun.flow.name} · ${short}`;
}

export type SummaryRow = Readonly<{
  id: string;
  name: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  status: string;
  tone: Tone;
  /** The running flow run's current step, which Open step opens. */
  open: Readonly<{ flowRun: string; step: string }> | null;
  archived: Readonly<{ by: string | null; at: string | null }> | null;
  tags: readonly string[];
}>;

export function summaryRow(summary: ArtifactSummary, name: string): SummaryRow {
  const run = summary.flowRun;
  const step = run?.step ?? null;
  const running = run !== null && run.state === "running" && step !== null;
  return {
    id: summary.id,
    name,
    createdBy: summary.createdBy,
    createdAt: summary.createdAt,
    updatedAt: summary.updatedAt,
    status:
      run === null
        ? "No flow run"
        : running && step !== null
          ? `${run.flow.name}: ${step.name} · ${stateLabel[step.state]}`
          : `${run.flow.name}: finished`,
    tone:
      run === null
        ? "neutral"
        : running && step !== null
          ? stateTone[step.state]
          : "green",
    open: running && step !== null ? { flowRun: run.id, step: step.id } : null,
    archived: summary.archived
      ? { by: summary.archivedBy, at: summary.archivedAt }
      : null,
    tags: summary.tags ?? [],
  };
}

/** The open steps of work needing the person, which Home reads to word each item. */
export const waitingReads = (
  summaries: readonly ArtifactSummary[],
): readonly OpenCandidate[] =>
  summaries.flatMap((a) =>
    a.flowRun?.step?.state === "open"
      ? [{ artifact: a.id, flowRun: a.flowRun.id, step: a.flowRun.step.id }]
      : [],
  );

/**
 * "Waiting for you": exactly the artifacts Studio lists as needing the
 * person, an open step worded from its read, a failed round as one to ask
 * again; `unread` counts the open steps whose read was refused.
 */
export function waitingForMe(
  navigation: Navigation,
  me: string,
  summaries: readonly ArtifactSummary[],
  reads: readonly Readonly<{ candidate: OpenCandidate; step: Step | null }>[],
  nameOf: (summary: ArtifactSummary) => string,
): Readonly<{ items: readonly OpenItem[]; unread: number }> {
  let unread = 0;
  const items = summaries.flatMap<OpenItem>((summary) => {
    const run = summary.flowRun;
    const at = run?.step;
    if (run === null || at === null || at === undefined) return [];
    const index = navigation.journey.indexOf(run.flow.id);
    const base = {
      artifact: summary.id,
      title: nameOf(summary),
      flowRun: run.id,
      flow: run.flow.id,
      step: at.id,
      stepName: at.name,
      flowName: run.flow.name,
      place:
        index < 0
          ? null
          : { index: index + 1, total: navigation.journey.length },
      version: at.version,
      time: summary.updatedAt,
    };
    if (at.state === "failed")
      return [
        {
          ...base,
          kind: "Retry",
          mine: null,
          status: "The round failed; anyone may ask AI again",
          rule: "",
        },
      ];
    if (at.state !== "open") return [];
    const step = reads.find(
      (r) =>
        r.candidate.artifact === summary.id && r.candidate.flowRun === run.id,
    )?.step;
    if (step === undefined || step === null) {
      unread += 1;
      return [];
    }
    const reacts = step.actions.some(
      (a) => a === "approve" || a === "request-revision",
    );
    return [
      {
        ...base,
        kind: step.current?.fields.some((field) => !field.readOnly)
          ? "Questions"
          : step.actions.includes("approve")
            ? "Approval"
            : "Revision",
        mine:
          step.current?.reactions.find((r) => r.person === me)?.reaction ??
          null,
        status: reacts
          ? "Not reacted yet"
          : "Fill your required inputs to react",
        rule: ruleProgress(step),
      },
    ];
  });
  return { items, unread };
}

/** The artifacts whose activity Home reads: those whose latest flow run finished, where executions run. */
export const activityReads = (
  summaries: readonly ArtifactSummary[],
): readonly string[] =>
  summaries.filter((a) => a.flowRun?.state === "finished").map((a) => a.id);

export type Activity = readonly Readonly<{
  artifact: string;
  events: readonly ArtifactEvent[] | null;
}>[];

/** Home's "Moving forward" and review waits, from summaries and the activity read for some of them. */
export function summaryProgress(
  summaries: readonly ArtifactSummary[],
  activity: Activity | null,
) {
  return summaries.map((summary) => {
    const entry = activity?.find((a) => a.artifact === summary.id);
    const events = entry?.events ?? null;
    const runs = events ? executionProgress(events) : [];
    const active = runs.find(
      (run) =>
        run.status === "Running" ||
        run.status === "Waiting for review approval",
    );
    const flow =
      summary.flowRun?.state === "running" ? summary.flowRun : undefined;
    return {
      summary,
      waiting: runs.some((run) => run.status === "Waiting for review approval"),
      moving:
        active !== undefined ||
        (flow !== undefined && flow.step?.state !== "open"),
      status:
        active?.status ??
        (flow ? `${flow.flow.name} · ${flow.step?.name ?? "in progress"}` : ""),
      time: events?.at(-1)?.time ?? summary.updatedAt,
      unread: entry !== undefined && entry.events === null,
    };
  });
}
