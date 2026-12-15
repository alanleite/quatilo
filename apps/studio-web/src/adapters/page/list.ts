// The sequences of the versioned lists (specs/070-studio-web-parity): the
// first page and "Load more" of the artifacts list, and what Home reads.
// Studio decides what each list holds; a refusal keeps the rows shown.
import {
  type ApiRefusal,
  type Artifact,
  type ArtifactSummary,
  type ExecutionRunView,
  isApiRefusal,
  type LaunchView,
  type ListQuery,
  type Step,
} from "../../domain/api.ts";
import {
  type Activity,
  activityReads,
  appendPage,
  type ListFilters,
  listQuery,
  sinceOf,
  waitingReads,
} from "../../domain/artifact-list.ts";
import type { OpenCandidate } from "../../domain/cycle.ts";
import type { StudioApi } from "../../ports.ts";
import { readActivity, readSteps } from "./start.ts";

export const pageSize = 50;

export type ListState = Readonly<{
  filters: ListFilters;
  /** The instant "Changed since" asked for, fixed by the first page and kept for its next pages. */
  since: string | undefined;
  /** Null until the first page arrives. */
  rows: readonly ArtifactSummary[] | null;
  cursor: string | null;
  pages: number;
  refusal: ApiRefusal | null;
  /** A collection signal arrived while more than one page showed. */
  changed: boolean;
}>;

export const listStart = (filters: ListFilters): ListState => ({
  filters,
  since: undefined,
  rows: null,
  cursor: null,
  pages: 0,
  refusal: null,
  changed: false,
});

/** Reads the first page again, with a new instant for "Changed since"; a refusal keeps the rows. */
export async function firstPage(
  api: StudioApi,
  token: string,
  state: ListState,
  now: number,
): Promise<ListState> {
  const since = sinceOf(state.filters.changed, now);
  const page = await api.artifactList(
    token,
    listQuery(state.filters, since, pageSize),
  );
  if (isApiRefusal(page)) return { ...state, refusal: page };
  return {
    filters: state.filters,
    since,
    rows: page.artifacts,
    cursor: page.nextCursor,
    pages: 1,
    refusal: null,
    changed: false,
  };
}

/**
 * Appends the next page with the first page's instant. A refused
 * continuation starts again from the first page once; when that is refused
 * too, the rows stay with the refusal.
 */
export async function nextPage(
  api: StudioApi,
  token: string,
  state: ListState,
  now: number,
): Promise<ListState> {
  if (state.cursor === null) return state;
  const page = await api.artifactList(token, {
    ...listQuery(state.filters, state.since, pageSize),
    cursor: state.cursor,
  });
  if (!isApiRefusal(page))
    return {
      ...state,
      rows: appendPage(state.rows ?? [], page),
      cursor: page.nextCursor,
      pages: state.pages + 1,
      refusal: null,
    };
  if (page.code !== "invalid-request") return { ...state, refusal: page };
  return firstPage(api, token, state, now);
}

/** How many collection signals a list has heard, and how many its rows cover. */
export type Coverage = Readonly<{ signals: number; covered: number }>;

/**
 * The state a finished read leaves: a first page Studio answered covers the
 * signals heard before it started, as does "Load more" that started again
 * from the first page; a next page covers none. A signal its rows
 * do not cover keeps the notice that the list changed, whatever read finished
 * last (CI-002).
 */
export function settle(
  next: ListState,
  read: "first" | "more",
  startedAt: number,
  coverage: Coverage,
): Readonly<{ state: ListState; covered: number }> {
  const first = read === "first" || (next.pages === 1 && next.refusal === null);
  const covered =
    first && next.refusal === null
      ? Math.max(coverage.covered, startedAt)
      : coverage.covered;
  return {
    state: { ...next, changed: coverage.signals > covered },
    covered,
  };
}

/** Every page of a query, up to `pages`; `more` when Studio has more. */
export async function readPages(
  api: StudioApi,
  token: string,
  query: ListQuery,
  pages = 5,
): Promise<
  | Readonly<{ artifacts: readonly ArtifactSummary[]; more: boolean }>
  | ApiRefusal
> {
  let artifacts: readonly ArtifactSummary[] = [];
  let cursor: string | null = null;
  for (let read = 0; read < pages; read += 1) {
    const page = await api.artifactList(token, {
      ...query,
      ...(cursor === null ? {} : { cursor }),
    });
    if (isApiRefusal(page)) return page;
    artifacts = appendPage(artifacts, page);
    cursor = page.nextCursor;
    if (cursor === null) return { artifacts, more: false };
  }
  return { artifacts, more: true };
}

export type HomeData = Readonly<{
  waiting: readonly ArtifactSummary[];
  moreWaiting: boolean;
  active: readonly ArtifactSummary[];
  moreActive: boolean;
  reads: readonly Readonly<{ candidate: OpenCandidate; step: Step | null }>[];
  activity: Activity;
  /** Active artifacts with an unresolved stopped execution (specs/061-close-pilot). */
  stopped: readonly ArtifactSummary[];
  /** The stopped executions the person may resolve, read from the artifacts needing them that have one. */
  resolvable: readonly Readonly<{
    artifact: string;
    run: ExecutionRunView;
  }>[];
  launchDecisions: readonly Readonly<{
    artifact: string;
    launch: LaunchView;
  }>[];
}>;

/**
 * What Home shows: the active work needing the person and the active work,
 * up to five pages of 100 each, a step read for each open step needing the
 * person, and activity for the artifacts whose latest flow run finished
 * and for those needing the person.
 */
export async function readHome(
  api: StudioApi,
  token: string,
): Promise<HomeData | ApiRefusal> {
  const [waiting, active, stopped] = await Promise.all([
    readPages(api, token, { needsMe: true, limit: 100 }),
    readPages(api, token, { limit: 100 }),
    readPages(api, token, { executionStopped: true, limit: 100 }),
  ]);
  if (isApiRefusal(waiting)) return waiting;
  if (isApiRefusal(active)) return active;
  if (isApiRefusal(stopped)) return stopped;
  const [reads, activity, pending] = await Promise.all([
    readSteps(api, token, waitingReads(waiting.artifacts)),
    readActivity(api, token, [
      ...new Set([
        ...activityReads(active.artifacts),
        ...waiting.artifacts.map((a) => a.id),
      ]),
    ]),
    Promise.all(
      waiting.artifacts
        .filter((a) => a.stoppedExecutions?.length || a.pendingLaunches?.length)
        .map((a) => api.artifact(token, a.id)),
    ),
  ]);
  const refusal = pending.find(isApiRefusal);
  if (refusal) return refusal;
  const details = pending.filter(
    (entry): entry is Artifact => !isApiRefusal(entry),
  );
  return {
    waiting: waiting.artifacts,
    moreWaiting: waiting.more,
    active: active.artifacts,
    moreActive: active.more,
    reads,
    activity,
    stopped: stopped.artifacts,
    resolvable: details.flatMap((entry) =>
      (entry.executionRuns ?? [])
        .filter((run) => run.state === "stopped" && run.canResolve)
        .map((run) => ({ artifact: entry.id, run })),
    ),
    launchDecisions: details.flatMap((entry) =>
      (entry.launches ?? [])
        .filter((launch) => launch.canDecide && launch.pending)
        .map((launch) => ({ artifact: entry.id, launch })),
    ),
  };
}
