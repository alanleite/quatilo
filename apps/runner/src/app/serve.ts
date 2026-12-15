// The Runner as a process that takes its work from the queue (spec 005,
// FR-020 to FR-024): it claims a step only while it has a free place under
// `runsAtOnce`, refuses a request it cannot run with `request-invalid`, runs
// the others with `runStep`, keeps each lease beside its run, and on a stop
// cancels every run and waits for each to conclude.
import { type Cancellation, cancellationFrom } from "../domain/cancellation.ts";
import type { Service } from "../domain/code.ts";
import type { CommandEnd } from "../domain/command.ts";
import type { RunnerConfig } from "../domain/config.ts";
import { type EventBody, runEvent } from "../domain/events.ts";
import type { RunnerOwner } from "../domain/identity.ts";
import { leaseDeadline, leaseSafe } from "../domain/lease.ts";
import type { WorkClaim } from "../domain/observed.ts";
import {
  isRequestRefused,
  type StepRequest,
  validateRequest,
} from "../domain/request.ts";
import { buildResult } from "../domain/result.ts";
import type { RunEvents, WorkSource } from "../ports.ts";
import { type RunPorts, runStep } from "./run-step.ts";

export type ServePorts = Readonly<
  Omit<RunPorts, "workSource" | "runEvents"> & {
    workSource: WorkSource;
    /** The run events of one claim, which cite its work item. */
    runEventsFor: (claim: WorkClaim) => RunEvents;
  }
>;

/** The workspace's answer to a request: its problems, and the services a code request uses. */
export type WorkspaceCheck = Readonly<{
  problems: readonly string[];
  services?: readonly Service[];
}>;

export type ServeInput = Readonly<{
  ports: ServePorts;
  config: RunnerConfig;
  /** Absolute path of the workspace, mounted read-only in every run. */
  workspace: string;
  user: Readonly<{ uid: number; gid: number }>;
  /** This Runner, as `serve` (spec 006). */
  owner: RunnerOwner;
  /** SIGINT or SIGTERM: claim nothing more, cancel every run, then return. */
  stop: Cancellation;
  drain?: Cancellation;
  waitAfterDrain?: () => Promise<void>;
  /**
   * What in the workspace keeps a request from running, such as a missing
   * skill, and, for a code request, the services it validated (spec 015).
   */
  checkWorkspace: (request: StepRequest) => Promise<WorkspaceCheck>;
  /** A message for standard error. */
  report: (message: string) => void;
}>;

const reasonOf = (error: unknown): string => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : String(error);
};

/** Takes and runs work until the stop arrives and every run has concluded. */
export async function serve(input: ServeInput): Promise<void> {
  const { ports, config, stop, drain } = input;
  const running = new Set<Promise<void>>();
  const claims = new AbortController();
  const stopClaims = () => claims.abort();
  const drainClaims = () => {
    input.report("runner draining for upgrade");
    claims.abort();
  };
  stop.signal.addEventListener("abort", stopClaims, { once: true });
  drain?.signal.addEventListener("abort", drainClaims, { once: true });
  if (stop.requested()) stopClaims();
  if (drain?.requested()) drainClaims();
  try {
    while (!claims.signal.aborted) {
      if (running.size >= config.runsAtOnce) {
        await Promise.race([
          ...running,
          stop.wait,
          ...(drain ? [drain.wait] : []),
        ]);
        continue;
      }
      const claim = await ports.workSource.next(claims.signal);
      if (claim === "cancelled") break;
      const run: Promise<void> = runClaim(input, claim)
        .catch((error) =>
          input.report(`a run stopped on a defect: ${reasonOf(error)}`),
        )
        .finally(() => {
          running.delete(run);
        });
      running.add(run);
    }
    await Promise.all([...running]);
    if (drain?.requested() && !stop.requested()) await input.waitAfterDrain?.();
  } finally {
    stop.signal.removeEventListener("abort", stopClaims);
    drain?.signal.removeEventListener("abort", drainClaims);
  }
}

/** The run's id and attempt: the work item's, or the request's for a local step. */
const refOf = (claim: WorkClaim) => {
  if (claim.item !== null)
    return { runId: claim.item.id, attempt: claim.item.attempt };
  const raw = (claim.step.kind === "read" ? claim.step.raw : null) as {
    runId?: unknown;
    attempt?: unknown;
  } | null;
  return {
    runId: typeof raw?.runId === "string" ? raw.runId : "unknown",
    attempt: typeof raw?.attempt === "number" ? raw.attempt : 1,
  };
};

async function problemsOf(
  input: ServeInput,
  claim: WorkClaim,
): Promise<
  | Readonly<{ request: StepRequest; services?: readonly Service[] }>
  | readonly string[]
> {
  if (claim.step.kind === "unreadable") return [claim.step.reason];
  const request = validateRequest(claim.step.raw, input.config);
  if (isRequestRefused(request)) return request.problems;
  const checked = await input.checkWorkspace(request);
  if (checked.problems.length > 0) return checked.problems;
  return checked.services === undefined
    ? { request }
    : { request, services: checked.services };
}

/** FR-024: a request the Runner cannot run starts nothing and fails its attempt. */
async function refuse(
  input: ServeInput,
  claim: WorkClaim,
  events: RunEvents,
  problems: readonly string[],
  leaseLost: () => boolean,
): Promise<void> {
  const { ports } = input;
  const run = refOf(claim);
  const emit = (body: EventBody) =>
    events.emit(
      runEvent(
        { id: ports.ids.next(), time: ports.clock.now().iso, run },
        body,
      ),
    );
  await emit({ type: "run.refused", problems });
  const decision = {
    outcome: "failed",
    diagnostic: "request-invalid",
  } as const;
  // As in runStep, a lease that was lost records no result (FR-023).
  if (leaseLost()) {
    await emit({ type: "run.finished", ...decision });
    return input.report(
      `the lease of ${run.runId} attempt ${run.attempt} was lost; its request-invalid result is not recorded`,
    );
  }
  const written = await ports.workSource.finish(
    claim,
    buildResult({
      run,
      decision,
      output: null,
      usage: null,
      evidenceHash: null,
      durationMs: 0,
      ran: null,
    }),
  );
  // As in runStep, run.finished comes after the result is recorded.
  await emit({ type: "run.finished", ...decision });
  if (written.kind !== "written" && written.kind !== "already")
    input.report(
      `the result of ${run.runId} attempt ${run.attempt} was not recorded: ${
        written.kind === "failed" ? written.reason : written.kind
      }`,
    );
}

async function runClaim(input: ServeInput, claim: WorkClaim): Promise<void> {
  const { ports, config, stop } = input;
  const events = ports.runEventsFor(claim);
  const cancel = new AbortController();
  const stopped = () => cancel.abort();
  stop.signal.addEventListener("abort", stopped, { once: true });
  if (stop.requested()) cancel.abort();
  let lost = false;
  const leaseLost = () => lost;
  // The lease is kept from the claim on, through validation and a refusal.
  const done = new AbortController();
  const keeper = keepLease(input, claim, done.signal, () => {
    lost = true;
    cancel.abort();
  });
  try {
    const checked = await problemsOf(input, claim);
    if (Array.isArray(checked))
      return await refuse(
        input,
        claim,
        events,
        checked as readonly string[],
        leaseLost,
      );
    const { request, services } = checked as Readonly<{
      request: StepRequest;
      services?: readonly Service[];
    }>;
    const end: CommandEnd = await runStep({
      ...(services === undefined ? {} : { services }),
      ports: { ...ports, workSource: ports.workSource, runEvents: events },
      config,
      request,
      workspace: input.workspace,
      user: input.user,
      owner: input.owner,
      claim,
      leaseLost,
      keep: false,
      cancellation: cancellationFrom(cancel.signal),
    });
    const label = `${request.runId} attempt ${request.attempt}`;
    if (end.kind === "refused")
      return await refuse(input, claim, events, end.problems, leaseLost);
    if (end.kind === "written" && end.defect !== undefined)
      input.report(`${label} failed on a defect: ${end.defect}`);
    if (end.folderLeft !== undefined)
      input.report(
        `the run folder of ${label} could not be deleted: ${end.folderLeft}`,
      );
    if (end.kind === "not-written")
      input.report(`the result of ${label} was not recorded: ${end.reason}`);
  } finally {
    done.abort();
    stop.signal.removeEventListener("abort", stopped);
    await keeper;
  }
}

/**
 * Renews the lease every `renewSeconds` until `done`; when a renewal is
 * refused, or none succeeds before the lease is within `renewSeconds` of its
 * end, calls `lose` (research R6).
 */
async function keepLease(
  input: ServeInput,
  claim: WorkClaim,
  done: AbortSignal,
  lose: () => void,
): Promise<void> {
  if (claim.lease === null) return;
  const { clock, workSource } = input.ports;
  const renewMs = input.config.renewSeconds * 1000;
  const pollMs = input.config.pollSeconds * 1000;
  let deadline = leaseDeadline(claim.lease);
  let wait = renewMs;
  while (!done.aborted) {
    await clock.sleep(
      Math.min(wait, Math.max(0, deadline - renewMs - clock.now().epochMs)),
      done,
    );
    if (done.aborted) return;
    if (!leaseSafe(deadline, clock.now().epochMs, renewMs)) {
      input.report(
        `the lease of ${claim.item?.id} ran short; stopping its run`,
      );
      return lose();
    }
    const startedAt = clock.now().epochMs;
    const late = new AbortController();
    const renewal = await Promise.race([
      workSource.renew(claim),
      clock
        .sleep(Math.max(0, deadline - renewMs - startedAt), late.signal)
        .then(() => ({ kind: "failed", reason: "no answer" }) as const),
    ]);
    late.abort();
    if (renewal.kind === "refused") {
      input.report(
        `the lease of ${claim.item?.id} was refused; stopping its run`,
      );
      return lose();
    }
    if (renewal.kind === "renewed") {
      if (renewal.leftMs !== null) deadline = startedAt + renewal.leftMs;
      wait = renewMs;
    } else {
      input.report(
        `renewing the lease of ${claim.item?.id} failed: ${renewal.reason}`,
      );
      wait = pollMs;
    }
  }
}
