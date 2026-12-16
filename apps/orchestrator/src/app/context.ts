// What every use case shares: the ports, the workspace as it is now, the
// checks before a dispatch, and performing a decision in the transaction
// that read its run.
import {
  declaredProviders,
  isModelProblems,
  parseModels,
  parseRollout,
  sessionModels,
} from "@quatilo/contracts";
import {
  approvedVersions,
  selectedRollout,
  type RolloutIdentity,
  sameRolloutIdentity,
} from "../domain/approval.ts";
import { isFactReadRefused, type FactReadRefused } from "../domain/facts.ts";
import {
  pullRequestContextOf,
  startedByReopening,
  studioWebUrlOf,
} from "../domain/pull-request.ts";
import {
  andThen,
  type Context,
  checksSetup,
  type Decided,
  type DispatchChecks,
  dispatch,
} from "../domain/decisions.ts";
import {
  currentStep,
  type ExecutionRun,
  needsDispatch,
} from "../domain/run.ts";
import {
  type Execution,
  isProblems,
  type Listener,
  type Loaded,
  loadExecutions,
  loadListeners,
  loadServices,
  type Options,
  type Problems,
  parseEnv,
  parseOptions,
  type Service,
} from "../domain/workspace.ts";
import type {
  Clock,
  CapabilityPlugins,
  CodeHost,
  ContentStore,
  Facts,
  Ids,
  OrchestratorStore,
  WorkRequests,
  Workspace,
} from "../ports.ts";

export type OrchestratorPorts<Tx> = Readonly<{
  store: OrchestratorStore<Tx>;
  work: WorkRequests<Tx>;
  facts: Facts<Tx>;
  content: ContentStore;
  workspace: Workspace;
  codeHost: CodeHost;
  capabilities?: CapabilityPlugins;
  clock: Clock;
  ids: Ids;
  /** A line for the operator, on standard error. */
  report: (line: string) => void;
}>;

/** Enough fresh ids for the largest decision. */
const idsPerDecision = 16;

export function contextOf<Tx>(ports: OrchestratorPorts<Tx>): Context {
  return {
    now: ports.clock.now(),
    ids: Array.from({ length: idsPerDecision }, () => ports.ids.next()),
  };
}

export async function readListeners<Tx>(
  ports: OrchestratorPorts<Tx>,
): Promise<Loaded<Listener>> {
  return loadListeners(await ports.workspace.listeners());
}

export async function readExecutions<Tx>(
  ports: OrchestratorPorts<Tx>,
): Promise<Loaded<Execution>> {
  const [files, skills] = await Promise.all([
    ports.workspace.executions(),
    ports.workspace.skills(),
  ]);
  return loadExecutions(files, new Set(skills));
}

export async function readServices<Tx>(
  ports: OrchestratorPorts<Tx>,
): Promise<readonly Service[] | Problems> {
  return loadServices(await ports.workspace.services());
}

export async function readOptions<Tx>(
  ports: OrchestratorPorts<Tx>,
): Promise<Options | Problems> {
  return parseOptions(await ports.workspace.options());
}

/**
 * The Studio web app's address from the workspace's `.env`, read each time
 * it is used; null when it is absent, and a line for the operator when the
 * file cannot be read or the address is invalid, which counts as absent.
 */
export async function readStudioWebUrl<Tx>(
  ports: OrchestratorPorts<Tx>,
): Promise<string | null> {
  const env = await ports.workspace.env().catch((error: unknown) => ({
    unreadable: String(error),
  }));
  if (env === null) return null;
  if (typeof env !== "string") {
    ports.report(
      `the workspace's .env cannot be read (${env.unreadable}); pull requests name the approved work without links`,
    );
    return null;
  }
  const read = studioWebUrlOf(parseEnv(env));
  if (read.problem !== null) ports.report(read.problem);
  return read.url;
}

/** What keeps the execution from running on this workspace: its services, its options and the code host. */
export async function setupProblems<Tx>(
  ports: OrchestratorPorts<Tx>,
  execution: Execution,
): Promise<readonly string[]> {
  const [services, options] = await Promise.all([
    readServices(ports),
    readOptions(ports),
  ]);
  const problems = [
    ...(isProblems(services) ? services.problems : []),
    ...(isProblems(options) ? options.problems : []),
  ];
  if (problems.length > 0) return problems;
  if (!execution.steps.some((s) => s.kind === "merge")) return [];
  const declared = services as readonly Service[];
  if (declared.length === 0)
    return ["the workspace declares no service, so there is nothing to merge"];
  return ports.codeHost.problems(declared.map((s) => s.repository));
}

/** The checks before dispatching the run's current step: approvals always, the setup at the run's start and the merge step's. */
export async function dispatchChecks<Tx>(
  ports: OrchestratorPorts<Tx>,
  tx: Tx,
  run: ExecutionRun,
): Promise<DispatchChecks | FactReadRefused> {
  const facts = await ports.facts.ofArtifact(tx, run.artifact);
  if (isFactReadRefused(facts)) return facts;
  const approval = approvedVersions(facts);
  const rollout =
    run.execution.rollout === undefined
      ? undefined
      : await checkedRollout(ports, facts, run);
  const setup = checksSetup(run)
    ? await setupProblems(ports, run.execution)
    : [];
  const step = currentStep(run);
  if (step?.kind !== "session")
    return { approval, rollout, setup, models: null };
  const [models, opencode, studioWebUrl] = await Promise.all([
    ports.workspace.models(),
    ports.workspace.opencode(),
    readStudioWebUrl(ports),
  ]);
  const session = {
    approval,
    rollout,
    setup,
    pullRequest: pullRequestContextOf(facts, studioWebUrl),
    reopened: startedByReopening(facts, run.flowRun),
  };
  if ("unreadable" in models.content)
    return {
      ...session,
      models: {
        problems: [`models.yaml cannot be read: ${models.content.unreadable}`],
      },
    };
  if ("unreadable" in opencode.content)
    return {
      ...session,
      models: {
        problems: [
          `opencode.json cannot be read: ${opencode.content.unreadable}`,
        ],
      },
    };
  const providers = declaredProviders(opencode.content.parsed);
  if (isModelProblems(providers)) return { ...session, models: providers };
  const file = parseModels(models.content.parsed, providers);
  if (isModelProblems(file)) return { ...session, models: file };
  return { ...session, models: sessionModels(file, step, providers) };
}

export async function checkedRollout<Tx>(
  ports: OrchestratorPorts<Tx>,
  facts: Parameters<typeof selectedRollout>[0],
  run: ExecutionRun,
): Promise<RolloutIdentity | Readonly<{ refused: string }>> {
  const selection = run.execution.rollout;
  if (selection === undefined) return { refused: "rollout is not selected" };
  const identity = selectedRollout(facts, selection);
  if ("refused" in identity) return identity;
  if (run.rollout !== undefined && !sameRolloutIdentity(run.rollout, identity))
    return { refused: "the approved rollout identity changed" };
  const [spec, rollout] = await Promise.all([
    ports.content
      .read(identity.specHash)
      .catch(() => ({ kind: "missing" as const })),
    ports.content
      .read(identity.rolloutHash)
      .catch(() => ({ kind: "missing" as const })),
  ]);
  if (spec.kind !== "found" || rollout.kind !== "found")
    return { refused: "the approved rollout files cannot be verified" };
  try {
    if (
      new TextDecoder("utf-8", { fatal: true }).decode(spec.bytes).length === 0
    )
      return { refused: "the approved spec is empty" };
  } catch {
    return { refused: "the approved spec is not UTF-8" };
  }
  if (!parseRollout(rollout.bytes).success)
    return { refused: "the approved rollout definition is invalid" };
  return identity;
}

/** Dispatches the run's current step when it waits for it, after the checks. */
export async function dispatchIfNeeded<Tx>(
  ports: OrchestratorPorts<Tx>,
  tx: Tx,
  decided: Decided,
  causedBy: string | null,
): Promise<Decided | FactReadRefused> {
  if (!needsDispatch(decided.run)) return decided;
  const checks = await dispatchChecks(ports, tx, decided.run);
  if (isFactReadRefused(checks)) return checks;
  return andThen(decided, (run) =>
    dispatch(run, checks, contextOf(ports), causedBy),
  );
}

/** Saves the run, enqueues its work, then writes its facts: the item lock before the fact write lock. */
export async function perform<Tx>(
  ports: OrchestratorPorts<Tx>,
  tx: Tx,
  before: ExecutionRun | null,
  decided: Decided,
): Promise<void> {
  if (before === null || decided.run !== before)
    await ports.store.saveRun(tx, {
      ...decided.run,
      revision: (before?.revision ?? -1) + 1,
    });
  for (const work of decided.work) await ports.work.enqueue(tx, work);
  if (decided.facts.length > 0) await ports.facts.write(tx, decided.facts);
}
