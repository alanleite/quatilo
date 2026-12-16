// The use case `runStep` (docs/architecture/runner.md, "A run step by step"):
// validate, take a place under the limit, prepare the run folder, start the
// container, send the instructions once, wait until every session of the run
// is finished, the timeout passes or a cancel arrives, stop and collect the
// evidence, remove the container and prove it gone, collect the output, write
// the result, delete the folder and release the place. It performs each step
// through the ports and decides with the pure domain; the outcome comes from
// the observation alone (data-model.md Lifecycle).

import type { Ran } from "@quatilo/contracts";
import type { Cancellation } from "../domain/cancellation.ts";
import {
  type CodeReport,
  codeProblems,
  codeReport,
  commitMessage,
  needsPullRequest,
  type Prepared,
  type Published,
  parsePullRequestFile,
  pullRequestFile,
  pullRequestFileMaxBytes,
  pullRequestText,
  readCodeProblems,
  repositoriesFile,
  repositoriesFilePath,
  type Service,
  type SessionPullRequest,
  shouldPush,
  targetsOf,
} from "../domain/code.ts";
import type { CommandEnd } from "../domain/command.ts";
import type { RunnerConfig } from "../domain/config.ts";
import { containerSpec, opencodeConfig } from "../domain/container-spec.ts";
import { type EventBody, runEvent } from "../domain/events.ts";
import { evidenceDocument, sumUsage } from "../domain/evidence.ts";
import { externalProvider, externalStep } from "../domain/external-model.ts";
import {
  descendantsOf,
  isFinished,
  mainFailed,
  type Snapshot,
} from "../domain/finished.ts";
import type { RunnerOwner } from "../domain/identity.ts";
import { runLayout } from "../domain/layout.ts";
import {
  containerName,
  messageIdFrom,
  type RunRef,
  runName,
  serverPasswordFrom,
  sessionIdFrom,
} from "../domain/names.ts";
import {
  initialObservation,
  type Observation,
  type ObservationField,
  observe,
} from "../domain/observation.ts";
import type {
  Connection,
  SessionRecord,
  Usage,
  WorkClaim,
} from "../domain/observed.ts";
import { decideOutcome } from "../domain/outcome.ts";
import { decideOutput, filesFolder } from "../domain/output.ts";
import {
  type ModelRef,
  maskedMessage,
  providerSignal,
  ranOf,
  resumeText,
  usableFallback,
} from "../domain/provider.ts";
import type { StepRequest } from "../domain/request.ts";
import { isRequestRefused, validateRequest } from "../domain/request.ts";
import {
  buildResult,
  type ResultFile,
  type RunOutput,
} from "../domain/result.ts";
import type {
  AgentSession,
  Clock,
  CodeHost,
  Containers,
  ContentStore,
  Ids,
  Repositories,
  RunEvents,
  RunFolders,
  WorkSource,
} from "../ports.ts";

/** Git and the code host, for code sessions (spec 015); null on a Runner configured without them. */
export type CodePorts = Readonly<{
  repositories: Repositories;
  codeHost: CodeHost;
}>;

/** Everything a run touches. */
export type RunPorts = Readonly<{
  workSource: WorkSource;
  contentStore: ContentStore;
  runFolders: RunFolders;
  containers: Containers;
  agentSession: AgentSession;
  runEvents: RunEvents;
  clock: Clock;
  ids: Ids;
  code: CodePorts | null;
}>;

/** What the use case receives once the command's own checks have passed. */
export type RunInput = Readonly<{
  ports: RunPorts;
  config: RunnerConfig;
  request: StepRequest;
  /** Absolute path of the workspace, mounted read-only. */
  workspace: string;
  /** The user and group ids the container runs as: the Runner's own. */
  user: Readonly<{ uid: number; gid: number }>;
  /** Who runs it, carried in the container's labels (spec 006, FR-012). */
  owner: RunnerOwner;
  /** The claim the request came from; its result goes back through it. */
  claim: WorkClaim;
  /**
   * Whether the cancel came because the lease could not be kept: then the
   * run stops as on a cancel and its result is not recorded (FR-023).
   */
  leaseLost?: () => boolean;
  keep: boolean;
  cancellation: Cancellation;
  /**
   * The workspace's services, read and validated by the command's workspace
   * check; only a code request uses them (spec 015, research R13).
   */
  services?: readonly Service[];
}>;

/** How often the wait reads a snapshot (research R4; spec 012, FR-005). */
export const pollMs = 250;

/**
 * How long the run must read finished before the wait ends: a finished
 * snapshot ends it only when finished snapshots, with none in between that
 * was not, began at least this long before it (spec 012, FR-005).
 */
export const settleMs = 500;

/** How often the start asks OpenCode whether it is ready. */
export const readyPollMs = 100;

type StopReason = "timeout" | "cancelled" | "session-error" | "provider-failed";

type Evidence = Readonly<{ hash: string | null; usage: Usage | null }>;

const noEvidence: Evidence = { hash: null, usage: null };

const reasonOf = (error: unknown): string => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : String(error);
};

const unique = (ids: readonly string[]): readonly string[] => [...new Set(ids)];

/** The work's answer, or `late` when `ms` passes first on the clock. */
async function within<T>(
  clock: Clock,
  work: Promise<T>,
  ms: number,
): Promise<T | "late"> {
  if (ms <= 0) return "late";
  const controller = new AbortController();
  const late = clock.sleep(ms, controller.signal).then(() => "late" as const);
  try {
    return await Promise.race([work, late]);
  } finally {
    controller.abort();
  }
}

/** FR-006: an invalid request, or a run folder or container already taken, starts nothing. */
async function refusal(input: RunInput): Promise<readonly string[]> {
  const valid = validateRequest(input.request, input.config);
  if (isRequestRefused(valid))
    return valid.problems.map((p) => `step request ${p}`);
  const code =
    valid.code === undefined
      ? []
      : codeProblems(
          valid.code,
          input.services ?? [],
          input.ports.code !== null,
        );
  if (code.length > 0) return code;
  if (valid.readCode !== undefined) {
    const problems = readCodeProblems(
      valid.readCode,
      input.services ?? [],
      input.ports.code !== null,
    );
    if (problems.length > 0) return problems;
  }
  return taken(input);
}

/** The run folder or the container name already in use, by any command. */
async function taken(input: RunInput): Promise<readonly string[]> {
  const { ports, request } = input;
  const run: RunRef = { runId: request.runId, attempt: request.attempt };
  const folderTaken = await ports.runFolders.exists(runName(run));
  // A listing Docker does not answer is left to the start (container-failed).
  const listed = await ports.containers.list(containerName(run));
  return [
    ...(folderTaken
      ? [`the run folder ${ports.runFolders.path(runName(run))} already exists`]
      : []),
    ...(listed !== "failed" && listed.length > 0
      ? [`the container ${containerName(run)} already exists`]
      : []),
  ];
}

export async function runStep(input: RunInput): Promise<CommandEnd> {
  const { ports, request, cancellation } = input;
  const run: RunRef = { runId: request.runId, attempt: request.attempt };

  const problems = await refusal(input);
  if (problems.length > 0) return { kind: "refused", problems };
  const emit = emitter(ports, run);
  await emit({ type: "run.validated" });

  // Take a place: the timeout and the duration start once it is held.
  await emit({ type: "run.waiting-for-place" });
  const place = await ports.runFolders.takePlace(cancellation);
  if (place === "cancelled")
    return conclude(input, {
      observation: observe(
        observe(initialObservation(), "removal", "notStarted"),
        "end",
        "cancelled",
      ),
      output: null,
      evidence: noEvidence,
      durationMs: 0,
      folder: "none",
      ran: null,
    });
  // Places that cannot be written fail the run before anything starts (FR-011).
  if (place === "failed")
    return conclude(input, {
      observation: observe(
        observe(initialObservation(), "removal", "notStarted"),
        "folderWrite",
        "failed",
      ),
      output: null,
      evidence: noEvidence,
      durationMs: 0,
      folder: "none",
      ran: null,
    });

  try {
    // Another command may have taken either during the wait (FR-006).
    const takenMeanwhile = await taken(input);
    if (takenMeanwhile.length > 0)
      return { kind: "refused", problems: takenMeanwhile };
    await emit({ type: "run.place-taken", place: place.index });
    const startedAt = ports.clock.now().epochMs;
    const state = initialState(
      request.code !== undefined,
      request.readCode !== undefined,
    );
    let defect: string | undefined;
    try {
      const end = await perform(input, state, startedAt);
      if (end !== null) return end;
    } catch (error) {
      // A defect: remove the container and prove it, discard the output, and
      // conclude as runner-failed, so a result is still written.
      defect = reasonOf(error);
      if (state.started && state.observation.removal !== "gone") {
        const removed = await ports.containers.remove(containerName(run));
        const listed = await ports.containers.list(containerName(run));
        state.observation = observe(
          state.observation,
          "removal",
          removed === "removed" && listed !== "failed" && listed.length === 0
            ? "gone"
            : "notGone",
        );
      }
      state.observation = observe(state.observation, "defect", "met");
      state.output = null;
    }
    const end = await conclude(input, {
      observation: state.observation,
      output: state.output,
      evidence: state.evidence,
      durationMs: ports.clock.now().epochMs - startedAt,
      folder: state.folder,
      code: state.code,
      ran: state.ran,
    });
    return defect !== undefined && end.kind === "written"
      ? { ...end, defect }
      : end;
  } finally {
    await ports.runFolders.release(place);
  }
}

/** What a run has done and seen so far; only `perform` changes it. */
type RunState = {
  observation: Observation;
  folder: "none" | "created";
  /** A container start was attempted, so its absence must be proven. */
  started: boolean;
  connection: Connection | null;
  mainId: string | null;
  stopReason: StopReason | null;
  /** The run's sessions in the last complete snapshot. */
  lastRun: readonly string[];
  evidence: Evidence;
  output: RunOutput | null;
  /** A code run's repositories, as prepared (spec 015). */
  prepared: readonly Prepared[];
  /** A code run's report, once every repository is published. */
  code: CodeReport | null;
  /** What the main session runs on, from its creation; null before. */
  ran: Ran | null;
  /** The resume message after the switch: only what follows it counts. */
  resumeId: string | null;
};

const initialState = (code: boolean, readCode: boolean): RunState => ({
  observation: code
    ? observe(initialObservation(), "removal", "notStarted")
    : readCode
      ? observe(
          observe(initialObservation(), "removal", "notStarted"),
          "publish",
          "notNeeded",
        )
      : observe(
          observe(
            observe(initialObservation(), "removal", "notStarted"),
            "repositories",
            "notNeeded",
          ),
          "publish",
          "notNeeded",
        ),
  folder: "none",
  started: false,
  connection: null,
  mainId: null,
  stopReason: null,
  lastRun: [],
  evidence: noEvidence,
  output: null,
  prepared: [],
  code: null,
  ran: null,
  resumeId: null,
});

const emitter =
  (ports: RunPorts, run: RunRef) =>
  (body: EventBody): Promise<void> =>
    ports.runEvents.emit(
      runEvent(
        { id: ports.ids.next(), time: ports.clock.now().iso, run },
        body,
      ),
    );

/**
 * Every phase from preparing to collecting the output. Returns a command end
 * only when the run must start nothing after all (a folder taken meanwhile);
 * otherwise null, with the state holding what the run observed.
 */
async function perform(
  input: RunInput,
  state: RunState,
  startedAt: number,
): Promise<CommandEnd | null> {
  const { ports, config, request, cancellation } = input;
  const { clock, ids, containers, agentSession: session } = ports;
  const run: RunRef = { runId: request.runId, attempt: request.attempt };
  const name = runName(run);
  const container = containerName(run);
  const emit = emitter(ports, run);
  const see = <F extends ObservationField>(field: F, value: Observation[F]) => {
    state.observation = observe(state.observation, field, value);
  };
  const deadline = startedAt + request.session.timeoutSeconds * 1000;
  const primary: ModelRef = {
    model: request.session.model,
    ...(request.session.thinking === undefined
      ? {}
      : { thinking: request.session.thinking }),
  };
  const fallback = usableFallback(primary, request.session.fallback);
  const graceMs = config.unreachableGraceSeconds * 1000;
  const connected = new Set<string>();

  /** Records a cancel or the timeout, the run's two reasons to stop early. */
  const interrupted = (): boolean => {
    if (cancellation.requested()) {
      see("end", "cancelled");
      state.stopReason = "cancelled";
      return true;
    }
    if (clock.now().epochMs >= deadline) {
      see("end", "timeout");
      state.stopReason = "timeout";
      return true;
    }
    return false;
  };

  /**
   * Records a cancel met after the wait, during the evidence, the removal or
   * the output: the run still ends `cancelled` and its output is discarded
   * (FR-025), while the rest of the cleanup goes on.
   */
  const cancelledSince = (): void => {
    if (cancellation.requested() && state.observation.end !== "cancelled")
      see("end", "cancelled");
  };

  const prepare = async (): Promise<"go" | "stop" | "taken"> => {
    if (interrupted()) return "stop";
    const created = await ports.runFolders.create(
      name,
      runLayout(request),
      ports.contentStore.read,
    );
    if (created.kind === "taken") return "taken";
    state.folder = "created";
    if (created.kind === "failed") {
      see("folderWrite", "failed");
      return "stop";
    }
    if (created.kind === "content") {
      see(
        "contentCheck",
        created.problem === "failed" ? "storeFailed" : created.problem,
      );
      return "stop";
    }
    if (
      (await ports.runFolders.copyWorkspace(
        name,
        input.workspace,
        config.credentialsFolder,
      )) !== "copied"
    ) {
      see("folderWrite", "failed");
      return "stop";
    }
    see("contentCheck", "ok");
    see("folderWrite", "ok");
    await emit({
      type: "run.prepared",
      files: request.versions.reduce((n, a) => n + a.files.length, 0),
    });
    if (request.code !== undefined || request.readCode !== undefined) {
      const repositories = await prepareRepositories();
      if (repositories !== "go") return repositories;
    }
    return interrupted() ? "stop" : "go";
  };

  /**
   * Prepares every declared repository on the artifact's branch, before any
   * container starts, and writes the file that describes them (spec 015,
   * FR-007 to FR-011).
   */
  const prepareRepositories = async (): Promise<"go" | "stop"> => {
    const code = ports.code;
    if (
      (request.code === undefined && request.readCode === undefined) ||
      code === null
    )
      return "stop";
    const folder = ports.runFolders.path(name);
    const prepared: Prepared[] = [];
    const selected = request.readCode?.services;
    for (const target of targetsOf(
      (input.services ?? []).filter(
        (s) => selected === undefined || selected.includes(s.id),
      ),
    )) {
      if (interrupted()) return "stop";
      const result = await code.repositories.prepare({
        folder,
        target,
        branch: request.code?.branch ?? target.base,
        prepare: request.code?.prepare ?? "from-scratch",
        signal: cancellation.signal,
      });
      if (result.kind === "failed") {
        if (interrupted()) return "stop";
        see("repositories", "failed");
        await emit({
          type: "run.repository-failed",
          service: target.service,
          phase: "prepare",
          reason: result.reason,
        });
        return "stop";
      }
      const { kind: _, ...repository } = result;
      prepared.push(repository);
    }
    state.prepared = prepared;
    const written = await ports.runFolders.writeText(
      name,
      repositoriesFilePath,
      request.code === undefined
        ? `${JSON.stringify({ repositories: prepared.map((p) => ({ service: p.service, path: `/run/repos/${p.service}`, base: p.base })) }, null, 2)}\n`
        : repositoriesFile(request.code, prepared),
    );
    if (written !== "written") {
      see("folderWrite", "failed");
      return "stop";
    }
    see("repositories", "prepared");
    await emit({
      type: "run.repositories-prepared",
      repositories: prepared.length,
      conflicted: prepared.filter((p) => p.conflicts.length > 0).length,
    });
    return "go";
  };

  const start = async (): Promise<Connection | "stop"> => {
    const image = request.session.image ?? config.image;
    const availability = await containers.imageExists(image);
    see("image", availability);
    if (availability !== "present") return "stop";
    if (interrupted()) return "stop";
    const password = serverPasswordFrom(ids.next(), ids.next());
    const spec = containerSpec({
      run,
      owner: input.owner,
      config,
      image,
      runFolder: ports.runFolders.path(name),
      workspace: `${ports.runFolders.path(name)}/workspace`,
      serverPassword: password,
      user: input.user,
      ...(request.session.preview === undefined
        ? {}
        : { preview: request.session.preview }),
      opencodeConfig: opencodeConfig(
        [
          request.session.model,
          ...(request.session.fallback === undefined
            ? []
            : [request.session.fallback.model]),
        ],
        request.session.contextLimit,
      ),
      ...(request.code === undefined && request.readCode === undefined
        ? {}
        : {
            repositories: state.prepared.map((p) => p.service),
            repositoriesReadOnly: request.readCode !== undefined,
          }),
    });
    // From here on the container may exist, so its absence is proven.
    state.started = true;
    const result = await containers.start(spec);
    if (result.kind !== "started") {
      see("containerStart", "failed");
      return "stop";
    }
    see("containerStart", "started");
    await emit({ type: "run.container-started", container });
    return { endpoint: result.endpoint, password };
  };

  /**
   * The container's end, when it has exited or vanished, or when it passed
   * its memory limit and a process inside was killed, which Docker reports on
   * a container that runs on; null while it runs normally.
   */
  const containerEnd = async (): Promise<
    "containerExited" | "oomKilled" | null
  > => {
    const found = await containers.state(container);
    if (found.kind === "exited")
      return found.oomKilled ? "oomKilled" : "containerExited";
    if (found.kind === "running") return found.oomKilled ? "oomKilled" : null;
    if (found.kind === "missing") return "containerExited";
    return null;
  };

  const waitReady = async (c: Connection): Promise<"go" | "stop"> => {
    const since = clock.now().epochMs;
    for (;;) {
      if (interrupted()) return "stop";
      if (await session.ready(c)) {
        see("ready", "ready");
        return "go";
      }
      const end = await containerEnd();
      if (end !== null) {
        see("end", end);
        return "stop";
      }
      if (clock.now().epochMs - since >= graceMs) {
        see("ready", "never");
        return "stop";
      }
      await clock.sleep(readyPollMs, cancellation.signal);
    }
  };

  const prepareModel = async (
    c: Connection,
    model: string,
  ): Promise<"go" | "stop"> => {
    const provider = externalProvider(model);
    if (provider === null) return interrupted() ? "stop" : "go";
    let result: "ready" | "pending" | "failed" = "pending";
    for (;;) {
      if (interrupted()) return "stop";
      const end = await containerEnd();
      if (end !== null) {
        see("end", end);
        return "stop";
      }
      if (interrupted()) return "stop";
      if (result === "failed") {
        see("end", "integrationUnavailable");
        if (state.mainId !== null) state.stopReason = "provider-failed";
        return "stop";
      }
      const next = externalStep(connected.has(provider), result);
      if (next === "ready") return "go";
      const left = Math.max(1, deadline - clock.now().epochMs);
      if (next === "connect") {
        const reply = await session.connectExternal(
          c,
          provider,
          left,
          cancellation.signal,
        );
        if (interrupted()) return "stop";
        if (reply === "connected" || reply === "unknown")
          connected.add(provider);
        result = reply === "failed" ? "failed" : "pending";
      } else {
        result = await session.externalModel(
          c,
          model,
          left,
          cancellation.signal,
        );
        if (interrupted()) return "stop";
      }
      if (result !== "ready")
        await clock.sleep(readyPollMs, cancellation.signal);
    }
  };

  /** After a send whose arrival is unknown, reads it for up to the unreachable grace. */
  const pollArrival = async (
    c: Connection,
    sessionId: string,
    messageId: string,
  ): Promise<"arrived" | "not-arrived" | "unknown" | "stop"> => {
    const since = clock.now().epochMs;
    for (;;) {
      const arrival = await session.arrival(c, sessionId, messageId);
      if (interrupted()) return "stop";
      if (arrival !== "unknown") return arrival;
      if (clock.now().epochMs - since >= graceMs) return "unknown";
      await clock.sleep(pollMs, cancellation.signal);
    }
  };

  /** Creates the main session and sends the instructions once (FR-016 to FR-018). */
  const send = async (c: Connection): Promise<string | "stop"> => {
    if (interrupted()) return "stop";
    const sessionId = sessionIdFrom(ids.next());
    const messageId = messageIdFrom(ids.next());
    const created = await session.create(c, {
      sessionId,
      ...primary,
    });
    if (created !== "created") {
      // FR-017: no instructions were sent, so nothing of the step ran.
      see("ready", "never");
      return "stop";
    }
    state.ran = ranOf(primary, null);
    // A cancel or the timeout met while the session was created: nothing of
    // the step was sent, so nothing runs that would need stopping.
    if (interrupted()) return "stop";
    state.mainId = sessionId;
    const message = {
      sessionId,
      messageId,
      instructions: request.session.instructions,
      skill: request.session.skill,
    };
    const attempt = async (): Promise<
      "sent" | "arrived" | "not-arrived" | "unknown" | "stop"
    > => {
      const sent = await session.send(c, message);
      if (sent.kind === "sent") return "sent";
      if (!sent.arrivalUnknown) return "not-arrived";
      return pollArrival(c, sessionId, messageId);
    };
    const first = await attempt();
    // Resend only with proof that the first did not arrive, and with the same
    // message id, so even a resend cannot add a second message (CI-003); and
    // never after a cancel or the timeout, which start no paid work (FR-025).
    const resend = first === "not-arrived";
    if (resend && interrupted()) return "stop";
    const sends = resend ? 2 : 1;
    const final = resend ? await attempt() : first;
    if (final === "stop") return "stop";
    if (final === "unknown") {
      see("send", "unknown");
      return "stop";
    }
    if (final === "not-arrived") {
      see("send", "notArrived");
      return "stop";
    }
    see("send", final);
    await emit({ type: "run.instructions-sent", sessionId, messageId, sends });
    return sessionId;
  };

  /** Ends the run on a provider that failed with no fallback left. */
  const providerFailed = (): void => {
    see("end", "providerFailed");
    state.stopReason = "provider-failed";
  };

  /**
   * Moves the main session to the fallback within the attempt (FR-011):
   * stops a call waiting for a retry, switches the model, records the
   * switch and sends the resume message once. `go` keeps waiting; `stop`
   * ends the wait with what it observed.
   */
  const switchToFallback = async (
    c: Connection,
    main: string,
    to: ModelRef,
    signal: NonNullable<ReturnType<typeof providerSignal>>,
    waiting: boolean,
  ): Promise<"go" | "stop"> => {
    // A cancel or the timeout met during a call wins over how it answered.
    if (waiting) {
      const stopped = await session.interrupt(c, main);
      if (interrupted()) return "stop";
      if (stopped !== "interrupted") {
        providerFailed();
        return "stop";
      }
    }
    if (interrupted()) return "stop";
    if ((await prepareModel(c, to.model)) === "stop") return "stop";
    const switched = await session.switchModel(c, main, to);
    if (switched !== "switched") {
      if (interrupted()) return "stop";
      providerFailed();
      return "stop";
    }
    // The session now runs on the fallback: recorded even when a cancel or
    // the timeout came meanwhile, which then stops it before the resume.
    state.ran = ranOf(to, signal.reason);
    await emit({
      type: "run.model-fallback",
      from: { model: primary.model, thinking: primary.thinking ?? null },
      to: { model: to.model, thinking: to.thinking ?? null },
      reason: signal.reason,
      error: {
        type: signal.error.type,
        status: signal.error.status,
        message: maskedMessage(signal.error.message),
      },
    });
    if (interrupted()) return "stop";
    const messageId = messageIdFrom(ids.next());
    const message = { sessionId: main, messageId, text: resumeText };
    const attempt = async (): Promise<
      "sent" | "arrived" | "not-arrived" | "unknown" | "stop"
    > => {
      const sent = await session.resume(c, message);
      if (interrupted()) return "stop";
      if (sent.kind === "sent") return "sent";
      if (!sent.arrivalUnknown) return "not-arrived";
      return pollArrival(c, main, messageId);
    };
    const first = await attempt();
    // As for the instructions: a second send only with proof that the first
    // did not arrive, with the same id, and never after a cancel or the
    // timeout (CI-003).
    const resend = first === "not-arrived";
    if (resend && interrupted()) return "stop";
    const final = resend ? await attempt() : first;
    if (final === "stop") return "stop";
    if (final === "unknown") {
      see("send", "unknown");
      return "stop";
    }
    if (final === "not-arrived") {
      providerFailed();
      return "stop";
    }
    state.resumeId = messageId;
    return "go";
  };

  /**
   * Polls the container and a snapshot every `pollMs` until finished
   * snapshots in a row span `settleMs`, a failed main session, the container's end, the
   * unreachable grace, the timeout or a cancel. Refuses every pending
   * permission request and question, never granting one (FR-019 to FR-023).
   */
  const waitFinished = async (c: Connection, main: string): Promise<void> => {
    const refused = new Set<string>();
    let finishedSince: number | null = null;
    let lastAnswer = clock.now().epochMs;
    for (;;) {
      if (interrupted()) return;
      const end = await containerEnd();
      if (end !== null) {
        see("end", end);
        return;
      }
      const snapshot: Snapshot = await session.snapshot(
        c,
        main,
        state.resumeId,
      );
      if (!snapshot.complete) {
        finishedSince = null;
        see("lastSnapshot", "unknown");
        if (clock.now().epochMs - lastAnswer > graceMs) {
          see("end", "unreachable");
          return;
        }
      } else {
        lastAnswer = clock.now().epochMs;
        state.lastRun = descendantsOf(main, snapshot.sessions).map((s) => s.id);
        for (const pending of snapshot.pending) {
          if (refused.has(pending.requestId)) continue;
          const answer = await session.refuse(c, pending);
          if (answer === "refused") refused.add(pending.requestId);
          await emit({
            type: "run.permission-refused",
            kind: pending.kind,
            sessionId: pending.sessionId,
            requestId: pending.requestId,
            refused: answer === "refused",
          });
        }
        const signal = providerSignal(snapshot.mainProblem);
        if (signal !== null) {
          if (interrupted()) return;
          // One switch per run, from the primary only (FR-012, CI-002).
          if (state.resumeId !== null || fallback === null) {
            providerFailed();
            return;
          }
          const waiting = snapshot.mainProblem?.waiting === true;
          if (
            (await switchToFallback(c, main, fallback, signal, waiting)) ===
            "stop"
          )
            return;
          finishedSince = null;
          lastAnswer = clock.now().epochMs;
          await clock.sleep(pollMs, cancellation.signal);
          continue;
        }
        if (mainFailed(snapshot)) {
          see("end", "error");
          state.stopReason = "session-error";
          return;
        }
        const finished = isFinished(snapshot);
        see("lastSnapshot", finished ? "finished" : "notFinished");
        const now = clock.now().epochMs;
        if (!finished) finishedSince = null;
        else if (finishedSince === null) finishedSince = now;
        if (finished && now - (finishedSince ?? now) >= settleMs) {
          // A deadline or a cancel met while this snapshot was read wins:
          // completion is accepted only before either (FR-021, FR-025).
          if (interrupted()) return;
          see("end", "finished");
          return;
        }
      }
      await clock.sleep(pollMs, cancellation.signal);
    }
  };

  /** Stores the evidence document, when any session was read (FR-026). */
  const storeEvidence = async (
    records: readonly SessionRecord[],
    unreadable: readonly string[],
  ): Promise<Evidence> => {
    const document = evidenceDocument(run, records, unreadable);
    const stored =
      document === null
        ? null
        : await ports.contentStore.write(
            new TextEncoder().encode(JSON.stringify(document)),
          );
    const hash = stored?.kind === "written" ? stored.hash : null;
    see(
      "evidence",
      stored === null
        ? "unreadable"
        : stored.kind === "written"
          ? "stored"
          : "storeFailed",
    );
    await emit({
      type: "run.evidence-stored",
      evidence: hash,
      sessions: records.length,
      unreadable: unreadable.length,
    });
    return { hash, usage: sumUsage(records, unreadable) };
  };

  /** Reads every session of the run until `untilMs`, then stores the evidence. */
  const collectEvidence = async (
    c: Connection,
    main: string,
    untilMs: number,
  ): Promise<Evidence> => {
    const left = () => untilMs - clock.now().epochMs;
    const listed = await within(clock, session.runSessions(c, main), left());
    const sessionIds = unique([
      main,
      ...state.lastRun,
      ...(listed === "late" || listed === "unknown" ? [] : listed),
    ]);
    const reads = await Promise.all(
      sessionIds.map(async (id) => ({
        id,
        read: await within(clock, session.read(c, id), left()),
      })),
    );
    return storeEvidence(
      reads.flatMap((r) =>
        r.read === "late" || r.read === "unreadable" ? [] : [r.read],
      ),
      reads
        .filter((r) => r.read === "late" || r.read === "unreadable")
        .map((r) => r.id),
    );
  };

  /** Stops every session, then reads the evidence within the stop grace (FR-024). */
  const stopAndCollect = async (
    c: Connection,
    main: string,
    reason: StopReason,
  ): Promise<Evidence> => {
    await emit({
      type: "run.stopping",
      reason:
        reason === "cancelled" && input.leaseLost?.() === true
          ? "lease-lost"
          : reason,
    });
    const until = clock.now().epochMs + config.stopGraceSeconds * 1000;
    const stopped = await within(
      clock,
      session.stopAll(c, main),
      until - clock.now().epochMs,
    );
    see("stop", stopped === "stopped" ? "stopped" : "failed");
    // Sessions that could not be stopped: the container goes at once, and
    // what could not be read stays unknown.
    if (stopped !== "stopped")
      return storeEvidence([], unique([main, ...state.lastRun]));
    return collectEvidence(c, main, until);
  };

  const prepared = await prepare();
  if (prepared === "taken")
    return {
      kind: "refused",
      problems: [
        `the run folder ${ports.runFolders.path(name)} already exists`,
      ],
    };
  if (prepared === "go") {
    const c = await start();
    if (c !== "stop") {
      state.connection = c;
      const main =
        (await waitReady(c)) === "go" &&
        (await prepareModel(c, primary.model)) === "go"
          ? await send(c)
          : "stop";
      if (main !== "stop") {
        await waitFinished(c, main);
        if (state.stopReason !== null)
          state.evidence = await stopAndCollect(c, main, state.stopReason);
        else if (state.observation.end === "finished") {
          see("stop", "notNeeded");
          state.evidence = await collectEvidence(
            c,
            main,
            clock.now().epochMs + graceMs,
          );
        }
      } else if (state.mainId !== null && state.stopReason !== null)
        // Cancelled or timed out while the instructions' arrival was read.
        state.evidence = await stopAndCollect(
          c,
          state.mainId,
          state.stopReason,
        );
    }
  }

  cancelledSince();
  // Remove the container and prove it is gone (FR-029); never skipped, not
  // even by a second signal (FR-025).
  if (state.started) {
    const removed = await containers.remove(container);
    const listed = await containers.list(container);
    const removal =
      removed === "failed"
        ? "notGone"
        : listed === "failed"
          ? "unknown"
          : listed.length === 0
            ? "gone"
            : "notGone";
    see("removal", removal);
    await emit({
      type: "run.container-removed",
      container,
      gone: removal === "gone",
    });
  }

  // Collect the output only now, and only when the main session finished
  // without error, no cancel came and the container is proven gone (FR-027).
  cancelledSince();
  if (
    state.observation.end === "finished" &&
    state.observation.removal === "gone"
  ) {
    const output = await collectOutput(input, see);
    // A cancel met while the output was read discards it.
    cancelledSince();
    state.output = state.observation.end === "finished" ? output : null;
    if (state.output !== null)
      await emit({
        type: "run.output-collected",
        files: state.output.files.length,
      });
  } else see("output", "skipped");

  // A code run publishes only when the run would otherwise succeed (spec
  // 015, FR-013, CI-005).
  if (request.code !== undefined) {
    cancelledSince();
    // Any failure observed so far, such as evidence that could not be
    // stored, already keeps the run from succeeding.
    if (
      state.output !== null &&
      state.observation.end === "finished" &&
      state.observation.failures.length === 0 &&
      ports.code !== null
    ) {
      await publish(input, state, see, emit, ports.code);
      // A cancel met during the last push: that push stays, and the run
      // still ends cancelled.
      cancelledSince();
    } else see("publish", "skipped");
  }
  return null;
}

/**
 * Commits every repository, then pushes each that needs it to the artifact's
 * branch, then ensures the pull requests (research R7, R8). A cancel, which a
 * lost lease also raises, is checked before each push: one already started
 * finishes, no further one starts.
 */
async function publish(
  input: RunInput,
  state: RunState,
  see: <F extends ObservationField>(field: F, value: Observation[F]) => void,
  emit: (body: EventBody) => Promise<void>,
  code: CodePorts,
): Promise<void> {
  const { ports, request, cancellation } = input;
  const branch = request.code?.branch ?? "";
  const run: RunRef = { runId: request.runId, attempt: request.attempt };
  const folder = ports.runFolders.path(runName(run));
  // Git commands here are bounded by their own limit, never by the cancel:
  // a push that started finishes.
  const signal = new AbortController().signal;
  const failed = async (
    service: string,
    phase: "commit" | "push" | "pull-request",
    reason: string,
  ) => emit({ type: "run.repository-failed", service, phase, reason });

  const commits: { head: string; ahead: boolean }[] = [];
  for (const repository of state.prepared) {
    const done = await code.repositories.commit({
      folder,
      service: repository.service,
      message: commitMessage({
        run,
        skill: request.session.skill,
        runner: input.owner.name,
      }),
      ...(repository.signedCommits === true
        ? {
            sign: {
              repository: repository.repository,
              expected: repository.branchHead,
            },
          }
        : {}),
      signal: repository.signedCommits ? cancellation.signal : signal,
    });
    if (repository.signedCommits && cancellation.requested()) {
      see("end", "cancelled");
      see("publish", "skipped");
      return;
    }
    if (done.kind === "invalid" || done.kind === "failed") {
      see("publish", done.kind === "invalid" ? "invalid" : "repositoryFailed");
      await failed(
        repository.service,
        "commit",
        done.kind === "invalid" ? done.problems.join("; ") : done.reason,
      );
      return;
    }
    commits.push({ head: done.head, ahead: done.ahead });
  }

  const published: Published[] = [];
  for (const [i, repository] of state.prepared.entries()) {
    const done = commits[i] as { head: string; ahead: boolean };
    const push = shouldPush(repository, done.head);
    if (push) {
      if (cancellation.requested()) {
        see("end", "cancelled");
        see("publish", "skipped");
        return;
      }
      const pushed = await code.repositories.push({
        folder,
        service: repository.service,
        repository: repository.repository,
        branch,
        commit: done.head,
        expected: repository.branchHead,
        ...(repository.signedCommits === true ? { signed: true } : {}),
        signal,
      });
      if (pushed.kind !== "pushed") {
        see("publish", pushed.kind === "moved" ? "moved" : "repositoryFailed");
        await failed(
          repository.service,
          "push",
          pushed.kind === "moved"
            ? `the remote refused the push: ${branch} is no longer at the head prepared for this attempt`
            : pushed.reason,
        );
        return;
      }
      await emit({
        type: "run.repository-pushed",
        service: repository.service,
        branch,
        commit: done.head,
      });
    }
    published.push({
      service: repository.service,
      head: done.head,
      pushed: push,
      pullRequest: null,
    });
  }

  const pullRequest = request.code?.pullRequest;
  const text = pullRequestText({
    run,
    branch,
    ...(pullRequest === undefined
      ? {}
      : {
          pullRequest,
          session: await sessionPullRequest(input, state.output),
        }),
  });
  const withPulls: Published[] = [];
  for (const [i, repository] of state.prepared.entries()) {
    const entry = published[i] as Published;
    const done = commits[i] as { head: string; ahead: boolean };
    if (repository.signedCommits && cancellation.requested()) {
      see("end", "cancelled");
      see("publish", "skipped");
      return;
    }
    if (!needsPullRequest(repository, entry.pushed, done.ahead)) {
      withPulls.push(entry);
      continue;
    }
    const pull = await code.codeHost.ensurePullRequest({
      repository: repository.repository,
      branch,
      base: repository.base,
      ...text,
    });
    if (pull.kind === "failed") {
      see("publish", "codeHostFailed");
      await failed(repository.service, "pull-request", pull.reason);
      return;
    }
    await emit({
      type: "run.pull-request-ready",
      service: repository.service,
      number: pull.number,
      url: pull.url,
      opened: pull.kind === "opened",
    });
    withPulls.push({
      ...entry,
      pullRequest: { number: pull.number, url: pull.url },
    });
  }
  see("publish", "published");
  state.code = codeReport(branch, state.prepared, withPulls);
}

/**
 * What the session wrote in `output/files/pull-request.json` (spec 110), read
 * from the collected output: null when it wrote none, the file is too large,
 * cannot be read or is invalid. It never fails the step.
 */
async function sessionPullRequest(
  input: RunInput,
  output: RunOutput | null,
): Promise<SessionPullRequest | null> {
  const listed = output?.files.find((f) => f.path === pullRequestFile);
  if (listed === undefined || listed.size > pullRequestFileMaxBytes)
    return null;
  const bytes = await input.ports.runFolders.readOutput(
    runName({ runId: input.request.runId, attempt: input.request.attempt }),
    `${filesFolder}/${pullRequestFile}`,
  );
  return bytes === "failed" ? null : parsePullRequestFile(bytes);
}

/** Hashes and stores every file under output/files/ (FR-027, FR-028). */
async function collectOutput(
  input: RunInput,
  see: <F extends ObservationField>(field: F, value: Observation[F]) => void,
): Promise<RunOutput | null> {
  const { ports, request } = input;
  const name = runName({ runId: request.runId, attempt: request.attempt });
  const entries = await ports.runFolders.listOutput(name);
  if (entries === "failed") {
    see("output", "readFailed");
    return null;
  }
  const decision = decideOutput(entries);
  if (decision.kind === "invalid") {
    see("output", "invalid");
    return null;
  }
  const files: ResultFile[] = [];
  for (const file of decision.files) {
    const bytes = await ports.runFolders.readOutput(name, file.source);
    if (bytes === "failed") {
      see("output", "readFailed");
      return null;
    }
    const stored = await ports.contentStore.write(bytes);
    if (stored.kind !== "written") {
      see("output", "storeFailed");
      return null;
    }
    files.push({ path: file.path, hash: stored.hash, size: bytes.byteLength });
  }
  see("output", "collected");
  return { files };
}

/** Decides the outcome, writes the result, then deletes or keeps the folder. */
async function conclude(
  input: RunInput,
  run: Readonly<{
    observation: Observation;
    output: RunOutput | null;
    evidence: Evidence;
    durationMs: number;
    folder: "none" | "created";
    code?: CodeReport | null;
    ran: Ran | null;
  }>,
): Promise<CommandEnd> {
  const { ports, request } = input;
  const ref: RunRef = { runId: request.runId, attempt: request.attempt };
  const name = runName(ref);
  const emit = emitter(ports, ref);
  const decision = decideOutcome(run.observation);
  const result = buildResult({
    run: ref,
    decision,
    output: run.output,
    usage: run.evidence.usage,
    evidenceHash: run.evidence.hash,
    durationMs: run.durationMs,
    code: run.code ?? null,
    ran: run.ran,
  });
  // A run whose lease was lost records no result: a later claim ends its
  // attempt, and a result from it would be refused anyway (FR-023).
  const written =
    input.leaseLost?.() === true
      ? ({ kind: "refused" } as const)
      : await ports.workSource.finish(input.claim, result);
  const kept =
    run.folder === "created" && input.keep
      ? ports.runFolders.path(name)
      : undefined;
  const removed =
    run.folder === "created" && !input.keep
      ? await ports.runFolders.remove(name)
      : "not-created";
  const folderLeft =
    removed === "failed" ? ports.runFolders.path(name) : undefined;
  if (kept !== undefined) await emit({ type: "run.kept", path: kept });
  if (folderLeft !== undefined)
    await emit({ type: "run.folder-left", folder: folderLeft });
  await emit({
    type: "run.finished",
    outcome: decision.outcome,
    diagnostic: decision.diagnostic,
  });
  const extra = {
    ...(kept === undefined ? {} : { kept }),
    ...(folderLeft === undefined ? {} : { folderLeft }),
  };
  if (written.kind === "written" || written.kind === "already")
    return { kind: "written", decision, ...extra };
  return {
    kind: "not-written",
    reason:
      written.kind === "exists"
        ? "the result file already exists"
        : written.kind === "refused"
          ? input.leaseLost?.() === true
            ? "the lease was lost"
            : "the attempt no longer holds its work item"
          : written.reason,
    ...extra,
  };
}
