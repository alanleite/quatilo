// Running an execution again (docs/architecture/studio.md, "Running again,
// with a note"; specs/036-rerun-execution): the execution runs of an
// artifact as its activity shows them, whether a person may ask to run one
// again now and why not, and the fact that records the request. Studio
// checks; the Orchestrator reacts to the fact and starts the new run.
import { z } from "zod";
import type { ArtifactEvent } from "./artifact-events.ts";
import { type Refusal, refusal } from "./errors.ts";
import type { FlowFile } from "./flow.ts";

export type ExecutionRunState =
  | "going"
  | "finished"
  | "cancelled"
  | "stopped"
  | "resolved";

/** An execution run of the artifact, read from the Orchestrator's facts in its activity. */
export type ExecutionRunSeen = Readonly<{
  id: string;
  execution: Readonly<{ id: string; name: string; version: number }>;
  state: ExecutionRunState;
  /** How a cancelled or stopped run ended, such as `failed` or `needs`; null otherwise. */
  kind: string | null;
  reason?: string | null;
  resolutionPending?: boolean;
  rolloutWait?: Readonly<{
    kind: "resource-check" | "external-merge";
    reason: string;
  }>;
  startedAt: string;
  endedAt: string | null;
}>;

/** The ways to run again; only `from-scratch` is delivered. */
export const restartModes = ["from-scratch", "continue"] as const;
export type RestartMode = (typeof restartModes)[number];

const endings: Readonly<Record<string, ExecutionRunState>> = {
  "execution-run.finished": "finished",
  "execution-run.cancelled": "cancelled",
  "execution-run.stopped": "stopped",
  "execution-run.resolved": "resolved",
};

/** The artifact's execution runs, in the order they started, each in the state its last ending gave it. */
export function executionRunsOf(
  events: readonly ArtifactEvent[],
): readonly ExecutionRunSeen[] {
  const starts = events.filter(
    (event, index) =>
      event.type === "execution-run.started" &&
      typeof event.executionRun === "string" &&
      events.findIndex(
        (other) =>
          other.type === "execution-run.started" &&
          other.executionRun === event.executionRun,
      ) === index,
  );
  return starts.map((start): ExecutionRunSeen => {
    const id = String(start.executionRun);
    const e = start.execution as
      | Readonly<{ id?: unknown; name?: unknown; version?: unknown }>
      | undefined;
    const end = events.findLast(
      (event) =>
        event.executionRun === id &&
        (endings[String(event.type)] !== undefined ||
          event.type === "execution-rollout.wait-changed"),
    );
    const request = events.findLast(
      (event) =>
        event.executionRun === id &&
        event.type === "execution-run.resolution-requested",
    );
    const resolutionPending =
      request !== undefined &&
      !events.some(
        (event) =>
          event.executionRun === id &&
          (event.type === "execution-run.resolution-rejected" ||
            event.type === "execution-run.resolved") &&
          event.request === request.factId,
      );
    const pending =
      end?.type === "execution-rollout.wait-changed"
        ? (end.pending as ExecutionRunSeen["rolloutWait"] | null)
        : null;
    return {
      id,
      execution: {
        id: String(e?.id ?? ""),
        name: String(e?.name ?? ""),
        version: Number(e?.version ?? 0),
      },
      state: pending ? "stopped" : (endings[String(end?.type)] ?? "going"),
      kind: pending?.kind ?? (typeof end?.kind === "string" ? end.kind : null),
      ...(pending
        ? { rolloutWait: pending, reason: pending.reason }
        : typeof end?.reason === "string"
          ? { reason: end.reason }
          : {}),
      ...(resolutionPending ? { resolutionPending } : {}),
      startedAt: String(start.time),
      endedAt:
        end === undefined ||
        (end.type === "execution-rollout.wait-changed" && !pending)
          ? null
          : String(end.time),
    };
  });
}

const executionFile = z.looseObject({
  id: z.string().min(1),
  restart: z.looseObject({ roles: z.array(z.string().min(1)) }),
});

/**
 * The roles each execution of the workspace names under `restart`, by
 * execution id. A file that does not name them is left out, so nobody may
 * run its execution again; the Orchestrator validates the whole file.
 */
export function restartRolesOf(
  files: readonly FlowFile[],
): ReadonlyMap<string, readonly string[]> {
  const named = files.flatMap((file): [string, readonly string[]][] => {
    if ("unreadable" in file.content) return [];
    const parsed = executionFile.safeParse(file.content.parsed);
    return parsed.success ? [[parsed.data.id, parsed.data.restart.roles]] : [];
  });
  // The first file naming an execution wins, as later entries of a Map replace earlier ones.
  return new Map(named.toReversed());
}

export type RestartOption =
  | Readonly<{ canRestart: true }>
  | Readonly<{
      canRestart: false;
      reason: Readonly<{ code: string; message: string }>;
    }>;

/**
 * Whether `person`, holding `roles`, may ask to run `run` again now: the
 * run is not going, no run of the artifact holds it, and the person holds
 * one of the roles its execution names under `restart`.
 */
export function restartOption(
  run: ExecutionRunSeen,
  all: readonly ExecutionRunSeen[],
  person: string,
  roles: readonly string[],
  restartRoles: readonly string[] | undefined,
): RestartOption {
  const no = (code: string, message: string): RestartOption => ({
    canRestart: false,
    reason: { code, message },
  });
  if (run.state === "going")
    return no("execution-run-going", "the execution run is still running");
  const holding = all.find((r) => r.state === "going" || r.state === "stopped");
  if (holding !== undefined)
    return no(
      "execution-run-going",
      holding.state === "going"
        ? `the execution run ${holding.id} is running on the artifact`
        : `the execution run ${holding.id} stopped for a person and holds the artifact`,
    );
  if (restartRoles === undefined)
    return no(
      "role-required",
      `the execution ${run.execution.id} is not in the workspace or names no roles under restart`,
    );
  if (!roles.some((r) => restartRoles.includes(r)))
    return no(
      "role-required",
      `${person} holds none of the roles the execution ${run.execution.id} names under restart: ${restartRoles.join(", ")}`,
    );
  return { canRestart: true };
}

/**
 * The request to run `run` again, as Studio's fact with the person as
 * actor, or why it is refused. Only `from-scratch` is delivered.
 */
export function decideRestart(
  input: Readonly<{
    artifact: string;
    run: ExecutionRunSeen | undefined;
    all: readonly ExecutionRunSeen[];
    person: string;
    roles: readonly string[];
    restartRoles: readonly string[] | undefined;
    mode: RestartMode;
    note: string | null;
  }>,
  ctx: Readonly<{ now: string; id: string }>,
): Readonly<Record<string, unknown>> | Refusal {
  if (input.run === undefined)
    return refusal("not-found", "the artifact has no such execution run");
  if (input.mode !== "from-scratch")
    return refusal(
      "restart-mode-unavailable",
      `running again ${input.mode} is not available yet; only from-scratch is`,
    );
  const option = restartOption(
    input.run,
    input.all,
    input.person,
    input.roles,
    input.restartRoles,
  );
  if (!option.canRestart)
    return refusal(
      option.reason.code === "role-required"
        ? "role-required"
        : "execution-run-going",
      option.reason.message,
    );
  const note = input.note?.trim() ?? "";
  return {
    id: ctx.id,
    type: "execution-run.restart-requested",
    version: 1,
    time: ctx.now,
    producer: "studio",
    actor: { kind: "person", id: input.person },
    artifact: input.artifact,
    payload: {
      executionRun: input.run.id,
      execution: input.run.execution.id,
      mode: input.mode,
      note: note === "" ? null : note,
      roles: [...input.roles],
    },
  };
}
