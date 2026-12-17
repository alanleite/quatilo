import type { ArtifactEvent, Json } from "./api.ts";
import {
  executionProgress,
  executionStateEvent,
  rolloutWait,
  safeEventUrl,
} from "./artifact-events.ts";

type ProgressRun = ReturnType<typeof executionProgress>[number];

export type MergeState = Readonly<{
  kind: "no-pull-request" | "waiting" | "merged" | "not-merged" | "unknown";
  text: string;
  url: string | null;
}>;

export type ExecutionEntry = Readonly<{
  run: ProgressRun;
  open: boolean;
  ended: string;
  rerunBy: string | null;
  merge: MergeState;
}>;

export type RerunRequest = Readonly<{ run: string; since: string }>;

export type RerunStatus = Readonly<{
  kind: "waiting" | "started";
  text: string;
}>;

const text = (value: Json | undefined): string =>
  typeof value === "string" || typeof value === "number" ? String(value) : "";

const after = (event: ArtifactEvent, position: string) =>
  BigInt(event.position) > BigInt(position);

const words = (value: string) => value.replaceAll("-", " ");

export function endedText(events: readonly ArtifactEvent[]): string {
  const last = events.findLast(executionStateEvent);
  switch (last?.type) {
    case "execution-run.started":
      return "Running";
    case "execution-rollout.wait-changed": {
      const pending = rolloutWait(last);
      return pending === null
        ? "Running"
        : `Needs attention: ${pending.reason}`;
    }
    case "execution-run.finished":
      return "Finished";
    case "execution-run.resolved":
      return "Resolved";
    case "execution-run.cancelled": {
      const kind = text(last.kind);
      const need = text(last.need);
      if (kind === "limit") return "Cancelled by the limit";
      return kind === ""
        ? "Cancelled"
        : `Cancelled: ${words(kind)}${need ? ` · ${need}` : ""}`;
    }
    case "execution-run.stopped": {
      const kind = text(last.kind);
      return kind === "" ? "Stopped" : `Stopped: ${words(kind)}`;
    }
    default:
      return "Unknown";
  }
}

const byWhom = (asked: ArtifactEvent) => {
  const person = text(asked.person);
  return person === "" ? "Run again" : `Run again by ${person}`;
};

const position = (event: ArtifactEvent) => BigInt(event.position);

export function rerunBy(
  all: readonly ArtifactEvent[],
  runEvents: readonly ArtifactEvent[],
): string | null {
  const started = runEvents.find((e) => e.type === "execution-run.started");
  if (started === undefined) return null;
  const asked = all
    .filter(
      (e) =>
        e.type === "execution-run.restart-requested" &&
        position(e) < position(started),
    )
    .at(-1);
  if (asked === undefined) return null;
  const between = all.some(
    (e) =>
      e.type === "execution-run.started" &&
      position(e) > position(asked) &&
      position(e) < position(started),
  );
  return between ? null : byWhom(asked);
}

function endReason(runEvents: readonly ArtifactEvent[], latest: boolean) {
  const ended = endedText(runEvents);
  const asked = runEvents.findLast(
    (e) => e.type === "execution-run.restart-requested",
  );
  return !latest &&
    asked !== undefined &&
    ["Running", "Unknown"].includes(ended)
    ? byWhom(asked)
    : ended;
}

const listed = (value: Json | undefined) =>
  Array.isArray(value) && value.length > 0;

export function mergeState(events: readonly ArtifactEvent[]): MergeState {
  const pending = rolloutWait(events.findLast(executionStateEvent));
  if (pending !== null)
    return {
      kind: pending.kind === "external-merge" ? "unknown" : "waiting",
      text: "Needs attention",
      url: null,
    };
  const merged = events.findLast((e) => e.type === "pull-request.merged");
  const pulls = events.filter(
    (e) =>
      e.type === "run.pull-request-ready" ||
      e.type === "pull-request.branch-updated",
  );
  const finished = events.findLast((e) => e.type === "execution-run.finished");
  const stopped = events.findLast((e) => e.type === "execution-run.stopped");
  if (
    stopped !== undefined &&
    (listed(stopped.merged) || text(stopped.kind) === "merge-unknown")
  )
    return { kind: "unknown", text: "Unknown", url: null };
  if (merged !== undefined || listed(finished?.merged))
    return {
      kind: "merged",
      text: "Merged",
      url: safeEventUrl(merged?.url) ?? safeEventUrl(pulls.at(-1)?.url),
    };
  const closed = events.findLast(
    (e) =>
      e.type === "pull-request.closed" ||
      e.type === "pull-request.closed-outside",
  );
  const lastPull = pulls.at(-1);
  if (
    closed !== undefined &&
    (lastPull === undefined || position(closed) > position(lastPull))
  )
    return {
      kind: "not-merged",
      text:
        closed.type === "pull-request.closed"
          ? "Closed after a reopening"
          : "Closed",
      url: safeEventUrl(closed.url) ?? safeEventUrl(lastPull?.url),
    };
  const cancelled = events.some((e) => e.type === "execution-run.cancelled");
  if (cancelled || stopped !== undefined)
    return { kind: "not-merged", text: "Not merged", url: null };
  if (finished !== undefined)
    return lastPull === undefined
      ? { kind: "unknown", text: "Unknown", url: null }
      : { kind: "waiting", text: "Open", url: safeEventUrl(lastPull.url) };
  if (pulls.length > 0)
    return {
      kind: "waiting",
      text: "Waiting for approval on GitHub",
      url: safeEventUrl(pulls.at(-1)?.url),
    };
  if (events.some((e) => e.type === "execution-run.started"))
    return { kind: "no-pull-request", text: "No pull request yet", url: null };
  return { kind: "unknown", text: "Unknown", url: null };
}

const startedAt = (run: ProgressRun) =>
  BigInt(
    (
      run.events.find((e) => e.type === "execution-run.started") ??
      run.events[0]
    )?.position ?? "0",
  );

export function executionEntries(
  events: readonly ArtifactEvent[],
): readonly ExecutionEntry[] {
  return executionProgress(events)
    .toSorted((a, b) => {
      const difference = startedAt(b) - startedAt(a);
      return difference > 0n ? 1 : difference < 0n ? -1 : 0;
    })
    .map((run, index) => ({
      run,
      open: index === 0,
      ended: endReason(run.events, index === 0),
      rerunBy: rerunBy(events, run.events),
      merge: mergeState(run.events),
    }));
}

export function rerunStatus(
  events: readonly ArtifactEvent[],
  request: RerunRequest,
): RerunStatus {
  const asked = events.find(
    (e) =>
      e.type === "execution-run.restart-requested" &&
      text(e.executionRun) === request.run &&
      after(e, request.since),
  );
  const started =
    asked !== undefined &&
    events.some(
      (e) => e.type === "execution-run.started" && after(e, asked.position),
    );
  return started
    ? { kind: "started", text: "Run again requested" }
    : { kind: "waiting", text: "Waiting for the new run to start" };
}

export function restartPending(events: readonly ArtifactEvent[]): boolean {
  const started = events.findLastIndex(
    (e) => e.type === "execution-run.started",
  );
  return events
    .slice(started + 1)
    .some((e) => e.type === "execution-run.restart-requested");
}

export type RerunForm = Readonly<{
  open: boolean;
  note: string;
  sending: boolean;
  error: string | null;
  asked: RerunRequest | null;
}>;

export const rerunClosed: RerunForm = {
  open: false,
  note: "",
  sending: false,
  error: null,
  asked: null,
};

export const rerunOpened = (form: RerunForm): RerunForm => ({
  ...form,
  open: true,
  error: null,
  asked: null,
});

export const rerunCancelled = (form: RerunForm): RerunForm => ({
  ...form,
  open: false,
  error: null,
});

export function rerunConfirmed(
  form: RerunForm,
  run: string,
): Readonly<{
  form: RerunForm;
  send: Readonly<{ run: string; note: string | null }> | null;
}> {
  if (!form.open || form.sending) return { form, send: null };
  const note = form.note.trim();
  return {
    form: { ...form, sending: true, error: null },
    send: { run, note: note === "" ? null : form.note },
  };
}

export const rerunAnswered = (
  form: RerunForm,
  refusal: string | null,
  request: RerunRequest,
): RerunForm =>
  refusal === null
    ? { ...rerunClosed, asked: request }
    : { ...form, sending: false, error: refusal, asked: null };
