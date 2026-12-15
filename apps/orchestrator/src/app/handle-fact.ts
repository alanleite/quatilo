// The Orchestrator's fact reader handles each fact in its transaction: a
// fact a listener names starts an execution run, and the Runner's
// `run.attempt-ended` for one of its work items ends a session step; a
// person's `execution-run.restart-requested` starts a new execution run
// (docs/architecture/orchestrator.md, "Listeners", "How a step ends",
// "Running again"). Every other fact changes nothing.
import { restartRun, sessionEnded, startRun } from "../domain/decisions.ts";
import { isFactReadRefused, type FactReadRefused } from "../domain/facts.ts";
import { listenersFor } from "../domain/listeners.ts";
import {
  type AttemptObserved,
  outcomeFile,
  outcomeOf,
} from "../domain/outcome.ts";
import {
  notesOf,
  requestOf,
  restartRefusal,
  restartRequested,
} from "../domain/restart.ts";
import type { ExecutionRun } from "../domain/run.ts";
import { orchestratorActor } from "../domain/facts.ts";
import { resolveRun } from "../domain/resolution.ts";
import {
  contextOf,
  dispatchIfNeeded,
  type OrchestratorPorts,
  perform,
  readExecutions,
  readListeners,
} from "./context.ts";

export type FactRead = Readonly<{
  id: string;
  type: string;
  artifact?: string;
  flowRun?: string;
  causedBy?: string;
  actor?: Readonly<{ kind?: string; id?: string }>;
  payload: Readonly<Record<string, unknown>>;
}>;

async function startFromListeners<Tx>(
  ports: OrchestratorPorts<Tx>,
  fact: FactRead,
  tx: Tx,
): Promise<undefined | FactReadRefused> {
  if (fact.artifact === undefined || fact.flowRun === undefined) return;
  if (await ports.store.isArtifactArchived(tx, fact.artifact)) {
    ports.report(
      `the artifact ${fact.artifact} is archived or missing; nothing started`,
    );
    return;
  }
  const listeners = await readListeners(ports);
  for (const p of listeners.problems) ports.report(`listeners: ${p}`);
  const matched = listenersFor(fact, listeners.byId.values());
  if (matched.length === 0) return;
  const executions = await readExecutions(ports);
  for (const listener of matched) {
    const execution = executions.byId.get(listener.execute);
    if (execution === undefined) {
      ports.report(
        `the listener ${listener.id} names the execution ${listener.execute}, which is missing or invalid; nothing started on ${fact.artifact}`,
      );
      for (const p of executions.problems) ports.report(`executions: ${p}`);
      continue;
    }
    const holding = await ports.store.holdingRun(tx, fact.artifact);
    if (holding !== null) {
      ports.report(
        `the artifact ${fact.artifact} has the execution run ${holding} going or stopped; the listener ${listener.id} started nothing`,
      );
      continue;
    }
    const started = startRun(
      {
        listener,
        execution,
        artifact: fact.artifact,
        flowRun: fact.flowRun,
        fact: fact.id,
      },
      contextOf(ports),
    );
    const decided = await dispatchIfNeeded(ports, tx, started, fact.id);
    if (isFactReadRefused(decided)) return decided;
    await perform(ports, tx, null, decided);
  }
}

/**
 * A person's request to run an execution run again: a new run, with a new
 * id, when the domain allows it; otherwise a line for the operator, and
 * nothing changes. The run the request names is read, never saved.
 */
async function startAgain<Tx>(
  ports: OrchestratorPorts<Tx>,
  fact: FactRead,
  tx: Tx,
): Promise<undefined | FactReadRefused> {
  const request = requestOf(fact);
  if ("unreadable" in request) {
    ports.report(`${request.unreadable}; nothing started`);
    return;
  }
  if (await ports.store.isArtifactArchived(tx, request.artifact)) {
    ports.report(
      `the artifact ${request.artifact} is archived or missing; nothing started`,
    );
    return;
  }
  const source = await ports.store.loadRun(tx, request.executionRun, false);
  const executions = await readExecutions(ports);
  const execution =
    source === null ? undefined : executions.byId.get(source.execution.id);
  const holding = await ports.store.holdingRun(tx, request.artifact);
  const refused = restartRefusal(request, source, execution, holding);
  if (refused !== null || source === null || execution === undefined) {
    ports.report(
      `the request ${request.fact} to run ${request.executionRun} again started nothing: ${refused}`,
    );
    if (execution === undefined)
      for (const p of executions.problems) ports.report(`executions: ${p}`);
    return;
  }
  const facts = await ports.facts.ofArtifact(tx, request.artifact);
  if (isFactReadRefused(facts)) return facts;
  const notes = notesOf(facts);
  const started = restartRun(
    source,
    { execution, person: request.person, fact: request.fact, notes },
    contextOf(ports),
  );
  const decided = await dispatchIfNeeded(ports, tx, started, request.fact);
  if (isFactReadRefused(decided)) return decided;
  await perform(ports, tx, null, decided);
}

/** What the attempt's end shows of the step's outcome. */
async function observe<Tx>(
  ports: OrchestratorPorts<Tx>,
  payload: Readonly<Record<string, unknown>>,
): Promise<AttemptObserved> {
  const result = payload.result as {
    outcome?: string;
    diagnostic?: string | null;
    output?: { files?: { path: string; hash: string }[] } | null;
  } | null;
  if (payload.item === "given-up") {
    const attempts = (payload.attempts ?? []) as {
      diagnostic?: string | null;
    }[];
    return {
      kind: "given-up",
      diagnostic: result?.diagnostic ?? attempts.at(-1)?.diagnostic ?? null,
    };
  }
  if (result?.outcome !== "succeeded")
    return { kind: "not-succeeded", diagnostic: result?.diagnostic ?? null };
  const file = result.output?.files?.find((f) => f.path === outcomeFile);
  if (file === undefined) return { kind: "no-outcome-file" };
  const read = await ports.content.read(file.hash);
  if (read.kind !== "found")
    return {
      kind: "outcome-unreadable",
      why: read.kind === "failed" ? read.reason : `its content is ${read.kind}`,
    };
  return {
    kind: "outcome-text",
    text: new TextDecoder().decode(read.bytes),
  };
}

async function endSessionStep<Tx>(
  ports: OrchestratorPorts<Tx>,
  fact: FactRead,
  tx: Tx,
): Promise<undefined | FactReadRefused> {
  const item = fact.payload.item;
  if (
    fact.causedBy === undefined ||
    (item !== "completed" && item !== "given-up")
  )
    return;
  const id = await ports.store.runOfWorkItem(tx, fact.causedBy);
  if (id === null) return;
  const run: ExecutionRun | null = await ports.store.loadRun(tx, id, true);
  if (run === null) return;
  const outcome = outcomeOf(await observe(ports, fact.payload));
  const result = fact.payload.result as {
    outcome?: string;
    output?: { files: { path: string; hash: string; size: number }[] } | null;
  } | null;
  const ended = sessionEnded(
    run,
    {
      workItem: fact.causedBy,
      outcome,
      fact: fact.id,
      files:
        item === "completed" && result?.outcome === "succeeded"
          ? (result.output?.files ?? [])
          : [],
    },
    contextOf(ports),
  );
  const decided = await dispatchIfNeeded(ports, tx, ended, fact.id);
  if (isFactReadRefused(decided)) return decided;
  await perform(ports, tx, run, decided);
}

export async function handleFact<Tx>(
  ports: OrchestratorPorts<Tx>,
  fact: FactRead,
  tx: Tx,
): Promise<undefined | FactReadRefused> {
  if (fact.type === "execution-run.resolution-requested") {
    const runId = fact.payload.executionRun;
    if (typeof runId !== "string") return;
    const run = await ports.store.loadRun(tx, runId, true);
    if (run === null) {
      if (fact.artifact === undefined) return;
      const history = await ports.facts.ofArtifact(tx, fact.artifact);
      if (isFactReadRefused(history)) return history;
      if (
        history.some(
          (event) =>
            event.type === "execution-run.resolution-rejected" &&
            event.payload.request === fact.id,
        )
      )
        return;
      await ports.facts.write(tx, [
        {
          id: ports.ids.next(),
          type: "execution-run.resolution-rejected",
          version: 1,
          time: ports.clock.now(),
          producer: "orchestrator",
          actor: orchestratorActor,
          artifact: fact.artifact,
          causedBy: fact.id,
          payload: {
            executionRun: runId,
            request: fact.id,
            reason: "The execution run no longer exists.",
          },
        },
      ]);
      return;
    }
    const history = await ports.facts.ofArtifact(
      tx,
      fact.artifact ?? run.artifact,
    );
    if (isFactReadRefused(history)) return history;
    if (
      history.some(
        (event) =>
          (event.type === "execution-run.resolved" ||
            event.type === "execution-run.resolution-rejected") &&
          event.payload.request === fact.id,
      )
    )
      return;
    const executions = await readExecutions(ports);
    const execution = executions.byId.get(run.execution.id);
    const wait = history.findLast(
      (event) =>
        event.type === "execution-rollout.wait-changed" &&
        event.payload.executionRun === runId,
    );
    const decided = resolveRun(
      run,
      {
        id: fact.id,
        artifact: fact.artifact,
        actorKind: fact.actor?.kind,
        causedBy: fact.causedBy,
        currentRolloutHold: wait?.payload.pending != null ? wait.id : undefined,
        execution: fact.payload.execution,
        roles: fact.payload.roles,
      },
      execution?.restartRoles,
      { id: ports.ids.next(), time: ports.clock.now() },
    );
    if (fact.artifact !== undefined && fact.artifact !== run.artifact) {
      const rejected = decided.facts[0];
      if (rejected !== undefined)
        await ports.facts.write(tx, [{ ...rejected, artifact: fact.artifact }]);
      return;
    }
    await perform(ports, tx, run, decided);
    return;
  }
  if (fact.type === "flow-run.finished")
    return startFromListeners(ports, fact, tx);
  if (fact.type === "run.attempt-ended") return endSessionStep(ports, fact, tx);
  if (fact.type === restartRequested) return startAgain(ports, fact, tx);
}
