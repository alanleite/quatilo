import type { ArtifactEvent, Json } from "./api.ts";

export type EventState = Readonly<{
  position: string;
  events: readonly ArtifactEvent[];
}>;

export const emptyEvents: EventState = { position: "0", events: [] };

export function reduceArtifactEvent(
  state: EventState,
  event: ArtifactEvent,
): EventState {
  if (
    !/^[1-9][0-9]*$/.test(event.position) ||
    BigInt(event.position) <= BigInt(state.position)
  )
    return state;
  return { position: event.position, events: [...state.events, event] };
}

const text = (value: Json | undefined): string =>
  typeof value === "string" || typeof value === "number" ? String(value) : "";

export function rolloutWait(event: ArtifactEvent | undefined) {
  const pending =
    event?.type === "execution-rollout.wait-changed" ? event.pending : null;
  if (pending === null || typeof pending !== "object" || Array.isArray(pending))
    return null;
  const { kind, reason } = pending as Readonly<Record<string, Json>>;
  return typeof reason === "string" &&
    (kind === "resource-check" || kind === "external-merge")
    ? { kind, reason }
    : null;
}

export const executionStateEvent = (event: ArtifactEvent): boolean =>
  event.type === "execution-rollout.wait-changed" ||
  (event.type.startsWith("execution-run.") &&
    event.type !== "execution-run.restart-requested" &&
    event.type !== "execution-run.resolution-requested" &&
    event.type !== "execution-run.resolution-rejected");

const name = (value: Json | undefined): string =>
  value && typeof value === "object" && !Array.isArray(value)
    ? text((value as Readonly<Record<string, Json>>).name)
    : "";

const attemptNumber = (value: Json | undefined): number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : 0;

const shortId = (id: string, ids: readonly string[]): string =>
  id.slice(
    0,
    Math.max(
      8,
      ...ids
        .filter((other) => other !== id)
        .map((other) => {
          const length = [...id].findIndex(
            (character, index) => character !== other[index],
          );
          return length < 0 ? id.length : length + 1;
        }),
    ),
  );

export function safeEventUrl(value: Json | undefined): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
      ? value
      : null;
  } catch {
    return null;
  }
}

type ProgressStep = Readonly<{
  name: string;
  attempt: number | null;
  status: string;
}>;
type ProgressRun = Readonly<{
  id: string;
  key: string;
  name: string;
  label: string;
  status: string;
  steps: readonly ProgressStep[];
  prs: readonly ArtifactEvent[];
  events: readonly ArtifactEvent[];
}>;

export function executionProgress(
  events: readonly ArtifactEvent[],
): readonly ProgressRun[] {
  const relevant = events.filter(
    (e) =>
      e.type.startsWith("execution-") ||
      e.type.startsWith("pull-request.") ||
      e.type === "run.pull-request-ready",
  );
  const startsByWork = relevant.filter(
    (e) => e.type === "execution-step.started" && text(e.workItem),
  );
  const workRuns = new Map(
    [...new Set(startsByWork.map((e) => text(e.workItem)))].map((work) => {
      const runs = [
        ...new Set(
          startsByWork
            .filter((event) => text(event.workItem) === work)
            .map((event) => text(event.executionRun)),
        ),
      ];
      return [work, runs.length === 1 ? runs[0] : ""];
    }),
  );
  const runOf = (event: ArtifactEvent) =>
    text(event.executionRun) || workRuns.get(text(event.runId)) || "";
  const ids = [...new Set(relevant.map(runOf).filter(Boolean))];
  const unnamed = relevant.filter((e) => !runOf(e));
  const runs = [
    ...ids.map((id) => ({
      id,
      events: relevant.filter((e) => runOf(e) === id),
    })),
    ...unnamed.map((e) => ({ id: "", events: [e] })),
  ];
  return runs.map(({ id, events: runEvents }) => {
    const runName = name(
      runEvents.find((e) => e.type === "execution-run.started")?.execution,
    );
    const duplicates =
      runs.filter(
        (run) =>
          name(
            run.events.find((e) => e.type === "execution-run.started")
              ?.execution,
          ) === runName,
      ).length > 1;
    const prefix = id ? shortId(id, ids) : "";
    const label = `${runName || "Unknown execution"}${id && (duplicates || !runName) ? ` · ${prefix}` : ""}`;
    const latest = runEvents.findLast(executionStateEvent);
    const pending = rolloutWait(latest);
    const going =
      latest?.type === "execution-run.started" ||
      (latest?.type === "execution-rollout.wait-changed" && pending === null);
    const lastWaitIndex = runEvents.findLastIndex(
      (event) => event.type === "execution-review.wait-changed",
    );
    const lastStarted = runEvents
      .slice(0, lastWaitIndex)
      .filter((event) => event.type === "execution-step.started")
      .at(-1);
    const waitingReview =
      going &&
      runEvents[lastWaitIndex]?.waiting === true &&
      !runEvents
        .slice(lastWaitIndex + 1)
        .some(
          (event) =>
            event.type === "execution-step.sent-back" ||
            event.type === "execution-step.started" ||
            (event.type === "execution-step.ended" &&
              lastStarted !== undefined &&
              event.start === lastStarted.start &&
              event.step === lastStarted.step),
        );
    const status =
      pending !== null
        ? "Needs attention"
        : going
          ? waitingReview
            ? "Waiting for review approval"
            : "Running"
          : latest?.type === "execution-run.finished"
            ? "Finished"
            : latest?.type === "execution-run.cancelled"
              ? `Cancelled${text(latest.kind) ? ` · ${text(latest.kind)}` : ""}${text(latest.need) ? ` · ${text(latest.need)}` : ""}`
              : latest?.type === "execution-run.resolved"
                ? "Resolved"
                : latest?.type === "execution-run.stopped"
                  ? `Stopped${text(latest.kind) ? ` · ${text(latest.kind)}` : ""}`
                  : "Unknown";
    const stepEvents = runEvents.filter(
      (e) =>
        (e.type === "execution-step.started" ||
          e.type === "execution-step.ended") &&
        text(e.step),
    );
    const starts = stepEvents
      .filter(
        (e) => e.type === "execution-step.started" && attemptNumber(e.start),
      )
      .toSorted((a, b) => attemptNumber(a.start) - attemptNumber(b.start));
    const steps = [...new Set(stepEvents.map((e) => text(e.step)))].map(
      (step) => {
        const matching = stepEvents.filter((e) => text(e.step) === step);
        const attempts = matching.map((e) => attemptNumber(e.start));
        const ordinal = Math.max(...attempts);
        const prefix = starts.filter((e) => attemptNumber(e.start) <= ordinal);
        const consistent =
          id !== "" &&
          ordinal > 0 &&
          prefix.length === ordinal &&
          prefix.every((e, index) => attemptNumber(e.start) === index + 1);
        const latestStep = matching
          .filter((e) => attemptNumber(e.start) === ordinal)
          .at(-1);
        return {
          name: step,
          attempt: consistent
            ? prefix.filter((e) => text(e.step) === step).length || null
            : null,
          status:
            latestStep?.type === "execution-step.started"
              ? pending === null
                ? "started"
                : "paused"
              : `${text(latestStep?.outcome) || "unknown"}${text(latestStep?.need) ? ` · ${text(latestStep?.need)}` : ""}`,
        };
      },
    );
    const prEvents = runEvents.filter(
      (e) =>
        e.type.startsWith("pull-request.") ||
        e.type === "run.pull-request-ready",
    );
    const prs = prEvents.filter(
      (event, index) =>
        !(text(event.repository) || text(event.service)) ||
        !text(event.number) ||
        !prEvents
          .slice(index + 1)
          .some(
            (later) =>
              (!text(later.repository) ||
                !text(event.repository) ||
                text(later.repository) === text(event.repository)) &&
              text(later.service) === text(event.service) &&
              text(later.number) === text(event.number),
          ),
    );
    return {
      id,
      key: id || `event-${runEvents[0]?.position}`,
      name: runName,
      label,
      status,
      steps,
      prs,
      events: runEvents,
    };
  });
}

export function timelineSections(
  events: readonly ArtifactEvent[],
): readonly Readonly<{ label: string; events: readonly ArtifactEvent[] }>[] {
  const flowIds = [
    ...new Set(events.map((event) => text(event.flowRun)).filter(Boolean)),
  ];
  const flows = new Map(
    events
      .filter(
        (event) => event.type === "flow-run.started" && text(event.flowRun),
      )
      .map((event) => [text(event.flowRun), name(event.flow)]),
  );
  return events.reduce<
    readonly Readonly<{
      key: string;
      label: string;
      events: readonly ArtifactEvent[];
    }>[]
  >((groups, event) => {
    const flowRun = text(event.flowRun);
    const step = flowRun ? text(event.step) : "";
    const key = `${flowRun}\u0000${step}`;
    const label = flowRun
      ? `${flows.get(flowRun) || `Unknown flow · ${shortId(flowRun, flowIds)}`}${step ? ` · ${step}` : ""}`
      : "Other activity";
    const last = groups.at(-1);
    return last?.key === key
      ? [...groups.slice(0, -1), { ...last, events: [...last.events, event] }]
      : [...groups, { key, label, events: [event] }];
  }, []);
}

export function eventTime(time: string, now: number): string {
  const date = Date.parse(time);
  if (!Number.isFinite(date)) return "Unknown time";
  const seconds = Math.floor(Math.max(0, now - date) / 1000);
  const relative =
    seconds < 60
      ? "just now"
      : seconds < 3600
        ? `${Math.floor(seconds / 60)} min ago`
        : seconds < 86400
          ? `${Math.floor(seconds / 3600)} hr ago`
          : `${Math.floor(seconds / 86400)} d ago`;
  return `${new Date(date).toISOString().slice(0, 16).replace("T", " ")} UTC · ${relative}`;
}

/** The people of a `version.approval-lost`'s approvals, in its order; nothing it cannot read. */
const approvalPeople = (value: Json | undefined): readonly string[] =>
  Array.isArray(value)
    ? value.flatMap((approval) =>
        approval !== null &&
        typeof approval === "object" &&
        !Array.isArray(approval) &&
        text((approval as Readonly<Record<string, Json>>).person)
          ? [text((approval as Readonly<Record<string, Json>>).person)]
          : [],
      )
    : [];

export function describeArtifactEvent(event: ArtifactEvent): string {
  const step = text(event.step);
  const person = text(event.person);
  const prefix = person ? `${person}: ` : "";
  switch (event.type) {
    case "artifact-file.added":
      return `${text(event.round) ? `Round ${text(event.round)}` : "A round"} added ${text(event.name) || "a file"} to the file library`;
    case "artifact.file-changed":
      return `${prefix}${text(event.action)} ${text(event.name)}`;
    case "artifact.archived":
      return `${prefix}archived the artifact`;
    case "artifact.unarchived":
      return `${prefix}brought the artifact back from the archive`;
    case "artifact.tags-changed": {
      const list = (value: unknown) =>
        Array.isArray(value) ? value.map((tag) => text(tag)) : [];
      const changes = [
        ...list(event.added).map((tag) => `+${tag}`),
        ...list(event.removed).map((tag) => `−${tag}`),
      ];
      return `${step ? `${step}: ` : ""}tags ${changes.join(" ") || "changed"}`;
    }
    case "flow-run.started":
      return `${prefix}Flow ${name(event.flow) || "started"}${name(event.flow) ? " started" : ""}`;
    case "flow-run.finished":
      return `${prefix}Flow ${name(event.flow) || text(event.flow) || "unknown"} finished`;
    case "version.recorded":
      return `${prefix}${step}: version ${text(event.number)} opened`;
    case "version.approved":
      return `${prefix}${step}: version ${text(event.number)} approved`;
    case "version.revision-requested":
      return `${prefix}${step}: revision requested`;
    case "round.failed":
      return `${step}: round failed`;
    case "step.finished":
      return `${prefix}${step}: finished`;
    case "execution-run.started": {
      const execution = event.execution;
      const name =
        execution && typeof execution === "object" && !Array.isArray(execution)
          ? text((execution as Readonly<Record<string, Json>>).name)
          : "";
      return `${name || "Execution"} started`;
    }
    case "execution-run.finished":
      return "Execution finished";
    case "execution-run.cancelled":
      return `Execution cancelled: ${text(event.kind)}`;
    case "execution-run.stopped":
      return `Execution stopped: ${text(event.kind)}${event.reason ? ` · ${text(event.reason)}` : ""}`;
    case "execution-run.resolution-requested":
      return `${prefix}recorded a resolution: ${text(event.note)}`;
    case "execution-run.resolution-rejected":
      return `Resolution rejected: ${text(event.reason)}`;
    case "execution-run.resolved":
      return "Execution resolved";
    case "execution-rollout.wait-changed": {
      const pending = rolloutWait(event);
      return pending === null
        ? "Rollout check passed; execution resumed"
        : `Needs attention: ${pending.reason}`;
    }
    case "execution-run.restart-requested":
      return `${prefix}asked to run the execution again${text(event.mode) === "from-scratch" ? " from scratch" : ""}`;
    case "execution-step.started":
      return `${step}: started`;
    case "execution-step.ended":
      return `${step}: ${text(event.outcome)}${event.need ? ` (${text(event.need)})` : ""}`;
    case "execution-step.sent-back":
      return `${text(event.from)} returned to ${text(event.to)} (${text(event.returns)}/${text(event.max)})`;
    case "pull-request.branch-updated":
      return `${text(event.service)}: PR #${text(event.number)} updated`;
    case "run.pull-request-ready":
      return `${text(event.service)}: PR #${text(event.number)} opened`;
    case "execution-review.wait-changed":
      return event.waiting
        ? "Waiting for review approval"
        : "Review wait ended";
    case "pull-request.merged": {
      const outside = event.outside as Readonly<{ by?: Json }> | undefined;
      return `${text(event.service)}: PR #${text(event.number)} merged${outside === undefined || outside === null ? "" : ` outside Quatilo${text(outside.by) === "" ? "" : ` by ${text(outside.by)}`}`}`;
    }
    case "pull-request.closed-outside":
      return `${text(event.service)}: PR #${text(event.number)} closed outside Quatilo${text(event.by) === "" ? "" : ` by ${text(event.by)}`}`;
    case "pull-request.closed":
      return `${text(event.service)}: PR #${text(event.number)} closed after a reopening${event.branchDeleted === true ? " · branch deleted" : ""}`;
    case "step.reopened":
      return `${prefix}reopened version ${text(event.number)} of ${step}`;
    case "version.approval-lost": {
      const approvers = approvalPeople(event.approvals);
      return `${step}: version ${text(event.number)} lost its approval${approvers.length > 0 ? ` (approved by ${approvers.join(", ")})` : ""}`;
    }
    default:
      return event.type;
  }
}
