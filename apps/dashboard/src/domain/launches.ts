// The Orchestrator's executions and launches as it stores them, and what the
// Executions and Launches views show of them: which executions wait for a
// person, which were Resolved, and for each launch its stage, its place in its
// area's queue, its A/B comparison, its protection checks, its effects and the
// decisions people asked for (docs/architecture/orchestrator.md).
import { mask } from "./mask.ts";

export type ExecutionRow = Readonly<{
  id: string;
  artifact: string;
  /** The artifact's title, or null when it has none or Studio's table cannot be read. */
  artifactTitle: string | null;
  state: string;
  inMerge: boolean;
  startedAt: string;
  revision: number;
  document: unknown;
}>;

/** A fact about an execution, by the `executionRun` its payload names. */
export type ExecutionFactRow = Readonly<{
  order: string;
  id: string;
  type: string;
  time: string;
  actorKind: string;
  actorId: string;
  executionRun: string;
  payload: unknown;
}>;

export type ExecutionsRead = Readonly<{
  total: number;
  rows: readonly ExecutionRow[];
  facts: readonly ExecutionFactRow[];
}>;

export type LaunchRow = Readonly<{
  id: string;
  admissionOrder: string;
  stage: string;
  dueAt: string | null;
  document: unknown;
  /** The approved version the execution froze: flow run, step, version, spec and rollout hashes. */
  rollout: unknown;
  artifactTitle: string | null;
}>;

/** An event of `launch_facts`, the launch's own copy of its facts. */
export type LaunchFactRow = Readonly<{
  sequence: string;
  launch: string;
  type: string;
  time: string;
  payload: unknown;
}>;

/** A `launch.decision-requested` fact, written by Studio for a person. */
export type DecisionRow = Readonly<{
  order: string;
  id: string;
  time: string;
  person: string;
  payload: unknown;
}>;

export type LaunchesRead = Readonly<{
  rows: readonly LaunchRow[];
  facts: readonly LaunchFactRow[];
  decisions: readonly DecisionRow[];
}>;

export const executionListLimit = 200;
export const executionFactLimit = 1000;
export const launchListLimit = 200;
export const launchFactLimit = 2000;
export const decisionLimit = 500;

/** The fact types the Executions view reads, all of them about one execution run. */
export const executionFactTypes = [
  "execution-run.started",
  "execution-run.stopped",
  "execution-run.cancelled",
  "execution-run.finished",
  "execution-run.resolution-requested",
  "execution-run.resolution-rejected",
  "execution-run.resolved",
  "execution-rollout.wait-changed",
  "pull-request.merged",
] as const;

export const maskedExecutions = (read: ExecutionsRead): ExecutionsRead =>
  mask(read) as ExecutionsRead;

export const maskedLaunches = (read: LaunchesRead): LaunchesRead =>
  mask(read) as LaunchesRead;

const record = (value: unknown): Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const list = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : [];
const text = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;
/** A link the page may make clickable: only an https URL, never `javascript:` or another scheme. */
export const httpsUrl = (value: unknown): string | null => {
  const url = text(value);
  return url !== null && /^https:\/\//i.test(url) ? url : null;
};
const number = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const byOrder = (a: { order: string }, b: { order: string }) =>
  Number(BigInt(a.order) - BigInt(b.order));

/* ---------- executions ---------- */

export type ExecutionKind =
  | "going"
  | "needs-person"
  | "rollout-hold"
  | "resolved"
  | "cancelled"
  | "finished";

export type Resolution = Readonly<{
  /** Pending while the Orchestrator has not answered the newest request. */
  state: "pending" | "rejected" | "resolved";
  person: string | null;
  note: string | null;
  requestedAt: string;
  reason: string | null;
}>;

export type ExecutionStep = Readonly<{
  id: string;
  kind: string;
  current: boolean;
  /** The outcome of the newest start of this step, or null when it never started. */
  outcome: string | null;
  starts: number;
}>;

export type PullView = Readonly<{
  service: string;
  number: number | null;
  url: string | null;
  state: string | null;
}>;

export type ExecutionView = Readonly<{
  row: ExecutionRow;
  name: string;
  kind: ExecutionKind;
  /** Why it stopped or ended, from the stored ending or the newest rollout wait. */
  endedKind: string | null;
  reason: string | null;
  resolution: Resolution | null;
  steps: readonly ExecutionStep[];
  pulls: readonly PullView[];
  facts: readonly ExecutionFactRow[];
}>;

const stopsForPerson = ["partial-merge", "merge-unknown"];
const rolloutHolds = ["resource-check", "external-merge"];

/**
 * An execution as the view shows it. A run stopped by a partial or unknown
 * merge waits for a person; a rollout wait holds it. A person can resolve
 * either; once the Orchestrator accepts the resolution, the run is cancelled
 * with its stop kind kept, which reads as Resolved.
 */
export function executionView(
  row: ExecutionRow,
  facts: readonly ExecutionFactRow[],
): ExecutionView {
  const document = record(row.document);
  const execution = record(document.execution);
  const ended = record(document.ended);
  const own = facts
    .filter((fact) => fact.executionRun === row.id)
    .toSorted(byOrder);
  const endedKind = text(ended.kind);
  const wait = own.findLast((f) => f.type === "execution-rollout.wait-changed");
  const pending = record(record(wait?.payload).pending);
  const kind: ExecutionKind =
    row.state === "stopped"
      ? endedKind !== null && rolloutHolds.includes(endedKind)
        ? "rollout-hold"
        : text(pending.kind) !== null && endedKind === null
          ? "rollout-hold"
          : "needs-person"
      : row.state === "cancelled"
        ? endedKind !== null &&
          (stopsForPerson.includes(endedKind) ||
            rolloutHolds.includes(endedKind))
          ? "resolved"
          : "cancelled"
        : row.state === "finished"
          ? "finished"
          : "going";
  const lastStop = own.findLast(
    (f) =>
      f.type === "execution-run.stopped" ||
      (f.type === "execution-rollout.wait-changed" &&
        record(record(f.payload).pending).kind !== undefined),
  );
  const request = own.findLast(
    (f) =>
      f.type === "execution-run.resolution-requested" &&
      (lastStop === undefined || byOrder(f, lastStop) > 0),
  );
  const answer = request
    ? own.findLast(
        (f) =>
          (f.type === "execution-run.resolved" ||
            f.type === "execution-run.resolution-rejected") &&
          record(f.payload).request === request.id,
      )
    : undefined;
  const steps = list(execution.steps).map((value, index): ExecutionStep => {
    const step = record(value);
    const id = text(step.id) ?? `step ${index + 1}`;
    const starts = list(document.starts)
      .map(record)
      .filter((start) => start.step === id);
    return {
      id,
      kind: text(step.kind) ?? "session",
      current: number(document.step) === index && row.state === "going",
      outcome: text(starts.at(-1)?.outcome),
      starts: starts.length,
    };
  });
  return {
    row,
    name: text(execution.name) ?? text(execution.id) ?? "Execution",
    kind,
    endedKind:
      endedKind ?? (kind === "rollout-hold" ? text(pending.kind) : null),
    reason: text(ended.reason) ?? text(pending.reason),
    resolution: request
      ? {
          state:
            answer === undefined
              ? "pending"
              : answer.type === "execution-run.resolved"
                ? "resolved"
                : "rejected",
          person: request.actorKind === "person" ? request.actorId : null,
          note: text(record(request.payload).note),
          requestedAt: request.time,
          reason: text(record(answer?.payload).reason),
        }
      : null,
    steps,
    pulls: list(record(document.merge).pulls).map((value) => {
      const pull = record(value);
      return {
        service: text(pull.service) ?? "service",
        number: number(pull.number),
        url: httpsUrl(pull.url),
        state: text(pull.state),
      };
    }),
    facts: own.toReversed(),
  };
}

export type ExecutionFilter = Readonly<{
  kinds: readonly ExecutionKind[];
  query: string;
}>;

export const allExecutions: ExecutionFilter = { kinds: [], query: "" };

const plain = (value: string) =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function executionMatches(
  view: ExecutionView,
  filter: ExecutionFilter,
): boolean {
  if (filter.kinds.length > 0 && !filter.kinds.includes(view.kind))
    return false;
  const query = plain(filter.query.trim());
  if (query === "") return true;
  return [
    view.name,
    view.row.id,
    view.row.artifact,
    view.row.artifactTitle ?? "",
  ]
    .map(plain)
    .some((field) => field.includes(query));
}

/** How many executions of each kind, in the order the view lists the kinds. */
export function executionCounts(
  views: readonly ExecutionView[],
): readonly Readonly<{ kind: ExecutionKind; count: number }>[] {
  const kinds: readonly ExecutionKind[] = [
    "needs-person",
    "rollout-hold",
    "going",
    "resolved",
    "cancelled",
    "finished",
  ];
  return kinds.map((kind) => ({
    kind,
    count: views.filter((view) => view.kind === kind).length,
  }));
}

/* ---------- launches ---------- */

/** The stages of a launch in order; a launch ends promoted or protected. */
export const launchStages = [
  "queued",
  "starting",
  "observing",
  "held",
  "awaiting-comparison",
  "promoting",
  "promoted",
  "protecting",
  "protected",
] as const;

export const finalStages = ["promoted", "protected"];

export type Reading = Readonly<{
  metric: string;
  variant: string | null;
  value: number | null;
  limit: number | null;
  worseWhen: string | null;
  sampleCount: number | null;
  minimumSample: number | null;
  problem: string | null;
  /** The value is past its limit in the worse direction. */
  breached: boolean;
}>;

export type Check = Readonly<{
  time: string;
  windowStart: string | null;
  windowEnd: string | null;
  groupBreach: boolean;
  serviceBreach: boolean;
  readings: readonly Reading[];
}>;

export type ComparisonGroup = Readonly<{
  variant: string;
  value: number | null;
  sampleCount: number | null;
}>;

export type Comparison = Readonly<{
  status: string;
  experiment: string | null;
  metric: string | null;
  criteria: string | null;
  difference: number | null;
  reason: string | null;
  groups: readonly ComparisonGroup[];
  observedAt: string | null;
}>;

export type Effect = Readonly<{
  effect: string;
  outcome: string;
  reason: string | null;
  time: string | null;
}>;

export type Decision = Readonly<{
  row: DecisionRow;
  action: string | null;
  roles: readonly string[];
  note: string | null;
  /** The Orchestrator's answer, or null while it has not answered. */
  accepted: boolean | null;
  reason: string | null;
}>;

export type QueuePlace = Readonly<{
  /** 1 for the first launch waiting in the area. */
  position: number;
  waiting: number;
  /** The launch holding the area, when one does. */
  holder: string | null;
}>;

export type LaunchView = Readonly<{
  row: LaunchRow;
  stage: string;
  area: string | null;
  service: string | null;
  environment: string | null;
  reason: string | null;
  pending: Readonly<{
    kind: string | null;
    reason: string | null;
    actions: readonly string[];
  }> | null;
  exposedAt: string | null;
  windowEnd: string | null;
  nextCheckAt: string | null;
  final: boolean;
  breached: boolean;
  queue: QueuePlace | null;
  comparison: Comparison | null;
  checks: readonly Check[];
  effects: readonly Effect[];
  decisions: readonly Decision[];
  policy: Readonly<Record<string, unknown>> | null;
  rolloutHash: string | null;
  specHash: string | null;
}>;

const readingOf = (value: unknown): Reading => {
  const r = record(value);
  const reading = number(r.value);
  const limit = number(r.limit);
  const worse = text(r.worseWhen);
  return {
    metric: text(r.metric) ?? "metric",
    variant: text(r.variant),
    value: reading,
    limit,
    worseWhen: worse,
    sampleCount: number(r.sampleCount),
    minimumSample: number(r.minimumSample),
    problem: text(r.problem),
    breached:
      reading !== null &&
      limit !== null &&
      (worse === "lower" ? reading < limit : reading > limit),
  };
};

const comparisonOf = (value: unknown): Comparison | null => {
  const c = record(value);
  if (Object.keys(c).length === 0) return null;
  return {
    status: text(c.status) ?? "unknown",
    experiment: text(c.experiment),
    metric: text(c.metric),
    criteria: text(c.criteria),
    difference: number(c.difference),
    reason: text(c.reason),
    groups: list(c.groups).map((group) => {
      const g = record(group);
      return {
        variant: text(g.variant) ?? "group",
        value: number(g.value),
        sampleCount: number(g.sampleCount),
      };
    }),
    observedAt: text(c.observedAt),
  };
};

/**
 * Each launch as the view shows it: its view as the Orchestrator keeps it,
 * its place among the launches waiting in its area by admission order, its
 * newest comparison, its protection checks and effects newest first, and the
 * decisions people asked for with the Orchestrator's answer.
 */
export function launchesView(read: LaunchesRead): readonly LaunchView[] {
  const viewOf = (row: LaunchRow) => record(record(row.document).view);
  return read.rows.map((row): LaunchView => {
    const document = record(row.document);
    const view = viewOf(row);
    const area = text(view.area);
    const facts = read.facts
      .filter((fact) => fact.launch === row.id)
      .toSorted((a, b) => Number(BigInt(b.sequence) - BigInt(a.sequence)));
    const inArea = read.rows.filter(
      (other) => area !== null && text(viewOf(other).area) === area,
    );
    const waiting = inArea
      .filter((other) => other.stage === "queued")
      .toSorted((a, b) =>
        Number(BigInt(a.admissionOrder) - BigInt(b.admissionOrder)),
      );
    const holder = inArea.find(
      (other) =>
        other.id !== row.id &&
        other.stage !== "queued" &&
        !finalStages.includes(other.stage),
    );
    const pending = record(view.pending);
    const answers = facts.filter((f) => f.type === "launch.decision-answered");
    const recorded = facts.find((f) => f.type === "launch.comparison-recorded");
    const effects = record(document.effects);
    const rollout = record(row.rollout);
    return {
      row,
      stage: row.stage,
      area,
      service: text(view.service),
      environment: text(view.environment),
      reason: text(view.reason),
      pending:
        Object.keys(pending).length === 0
          ? null
          : {
              kind: text(pending.kind),
              reason: text(pending.reason),
              actions: list(pending.actions).flatMap((a) =>
                typeof a === "string" ? [a] : [],
              ),
            },
      exposedAt: text(view.exposedAt),
      windowEnd: text(view.windowEnd),
      nextCheckAt: text(view.nextCheckAt),
      final: finalStages.includes(row.stage),
      breached: document.breached === true,
      queue:
        row.stage === "queued" && area !== null
          ? {
              position: waiting.findIndex((other) => other.id === row.id) + 1,
              waiting: waiting.length,
              holder: holder?.id ?? null,
            }
          : null,
      comparison:
        comparisonOf(document.comparison) ??
        comparisonOf(record(recorded?.payload).comparison),
      checks: facts
        .filter((f) => f.type === "launch.protection-checked")
        .map((f) => {
          const p = record(f.payload);
          return {
            time: f.time,
            windowStart: text(p.windowStart),
            windowEnd: text(p.windowEnd),
            groupBreach: p.groupBreach === true,
            serviceBreach: p.serviceBreach === true,
            readings: list(p.readings).map(readingOf),
          };
        }),
      effects: Object.entries(effects).map(([effect, outcome]) => {
        const last = facts.find(
          (f) =>
            f.type === "launch.effect-recorded" &&
            record(f.payload).effect === effect,
        );
        return {
          effect,
          outcome: text(outcome) ?? "unknown",
          reason: text(record(last?.payload).reason),
          time: last?.time ?? null,
        };
      }),
      decisions: read.decisions
        .filter((d) => record(d.payload).launch === row.id)
        .toSorted((a, b) => byOrder(b, a))
        .map((d) => {
          const p = record(d.payload);
          const answer = answers.find(
            (f) => record(f.payload).decision === d.id,
          );
          const a = record(answer?.payload);
          return {
            row: d,
            action: text(p.action),
            roles: list(p.roles).flatMap((r) =>
              typeof r === "string" ? [r] : [],
            ),
            note: text(p.note),
            accepted: answer ? a.accepted === true : null,
            reason: text(a.reason),
          };
        }),
      policy:
        Object.keys(record(document.policy)).length === 0
          ? null
          : record(document.policy),
      rolloutHash: text(rollout.rolloutHash),
      specHash: text(rollout.specHash),
    };
  });
}

/** Launches still going first, by admission order; then those that ended, newest first. */
export const orderedLaunches = (
  views: readonly LaunchView[],
): readonly LaunchView[] =>
  views.toSorted(
    (a, b) =>
      Number(a.final) - Number(b.final) ||
      (a.final
        ? Number(BigInt(b.row.admissionOrder) - BigInt(a.row.admissionOrder))
        : Number(BigInt(a.row.admissionOrder) - BigInt(b.row.admissionOrder))),
  );
