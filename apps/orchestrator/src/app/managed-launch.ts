import { type CurrentEvent, parseRollout } from "@quatilo/contracts";
import { sameRolloutIdentity } from "../domain/approval.ts";
import {
  type Event,
  isFactReadRefused,
  orchestratorActor,
} from "../domain/facts.ts";
import {
  addMinutes,
  applyLaunchChoice,
  launchSchedule,
  type ManagedLaunch,
  queueBlock,
  queuedLaunch,
  withPending,
} from "../domain/managed-launch.ts";
import { isProblems } from "../domain/workspace.ts";
import {
  checkedRollout,
  type OrchestratorPorts,
  readExecutions,
  readServices,
} from "./context.ts";

export const launchControllerLock = "managed-launch-controller";
export const launchReaderName = "orchestrator-launches";

export function launchEvent<Tx>(
  ports: OrchestratorPorts<Tx>,
  run: ManagedLaunch,
  type: string,
  payload: Readonly<Record<string, unknown>>,
): Event {
  return {
    id: ports.ids.next(),
    type,
    version: 1,
    time: ports.clock.now(),
    producer: "orchestrator",
    actor: orchestratorActor,
    artifact: run.artifact,
    payload: { launch: run.view.launch, ...payload },
  };
}

export async function saveLaunch<Tx>(
  ports: OrchestratorPorts<Tx>,
  tx: Tx,
  before: ManagedLaunch | null,
  next: ManagedLaunch,
  events: readonly Event[] = [],
): Promise<void> {
  const facts =
    JSON.stringify(before?.view) === JSON.stringify(next.view)
      ? events
      : [
          ...events,
          launchEvent(ports, next, "launch.progress-changed", next.view),
        ];
  await ports.store.saveManagedLaunch(tx, next);
  if (facts.length === 0) return;
  await ports.facts.write(tx, facts);
  for (const fact of facts)
    await ports.store.projectLaunch(tx, next.view.launch, fact);
}

type Admission = Extract<CurrentEvent, { type: "launch.admission-requested" }>;
type Decision = Extract<CurrentEvent, { type: "launch.decision-requested" }>;

async function admit<Tx>(
  ports: OrchestratorPorts<Tx>,
  tx: Tx,
  fact: Admission,
) {
  const { executionRun, approved, pulls } = fact.payload;
  if (await ports.store.managedLaunch(tx, executionRun)) return;
  const execution = await ports.store.loadRun(tx, executionRun, false);
  const recorded = execution?.merge?.pulls ?? [];
  if (
    execution?.state !== "finished" ||
    execution.merge?.observed !== true ||
    execution.artifact !== fact.artifact ||
    execution.flowRun !== fact.flowRun ||
    execution.rollout === undefined ||
    !sameRolloutIdentity(execution.rollout, approved) ||
    recorded.length !== pulls.length ||
    !recorded.every(
      (pull) =>
        pull.state === "merged" &&
        pull.checked?.head === pull.head &&
        pulls.some(
          (evidence) =>
            evidence.service === pull.service &&
            evidence.repository === pull.repository &&
            evidence.number === pull.number &&
            evidence.head === pull.head &&
            evidence.commit === pull.commit,
        ),
    )
  ) {
    ports.report(
      `launch admission ${executionRun} has no matching completed check`,
    );
    return;
  }
  const run = queuedLaunch({
    artifact: execution.artifact,
    order: fact.order,
    launch: executionRun,
    execution: execution.execution.id,
    now: ports.clock.now(),
  });
  await saveLaunch(ports, tx, null, run);
}

async function decide<Tx>(
  ports: OrchestratorPorts<Tx>,
  tx: Tx,
  fact: Decision,
) {
  const { launch, request, action, roles } = fact.payload;
  const run = await ports.store.managedLaunch(tx, launch);
  if (run === null || run.artifact !== fact.artifact) return;
  const history = await ports.store.launchHistory(tx, launch);
  if (
    history.some(
      (event) =>
        event.type === "launch.decision-answered" &&
        (event.payload as { decision?: unknown }).decision === fact.id,
    )
  )
    return;
  const allowed =
    (await readExecutions(ports)).byId.get(run.view.execution)?.restartRoles ??
    [];
  const pending = run.view.pending;
  const reason =
    pending === null ||
    pending.id !== request ||
    !pending.actions.includes(action) ||
    (action === "promote" &&
      (run.view.stage !== "awaiting-comparison" ||
        run.serviceHold ||
        run.comparison?.status !== "ready"))
      ? "This launch request is no longer current."
      : !roles.some((role) => allowed.includes(role))
        ? "The recorded roles do not authorize this decision."
        : action === "promote" && fact.payload.note.trim() === ""
          ? "Promotion requires a decision note."
          : (await ports.store.isArtifactArchived(tx, run.artifact))
            ? "This artifact is archived."
            : null;
  const next =
    reason === null
      ? applyLaunchChoice(
          run,
          action,
          ports.clock.now(),
          action === "promote" ? fact.id : ports.ids.next(),
        )
      : run;
  await saveLaunch(ports, tx, run, next, [
    launchEvent(ports, run, "launch.decision-answered", {
      request,
      decision: fact.id,
      accepted: reason === null,
      reason,
    }),
  ]);
}

export async function handleLaunchFact<Tx>(
  ports: OrchestratorPorts<Tx>,
  fact: CurrentEvent,
  tx: Tx,
): Promise<void> {
  if (
    fact.type !== "launch.admission-requested" &&
    fact.type !== "launch.decision-requested"
  )
    return;
  await ports.store.lockLaunch(tx, launchControllerLock);
  if (fact.type === "launch.admission-requested") await admit(ports, tx, fact);
  else await decide(ports, tx, fact);
}

export async function verifiedPolicy<Tx>(
  ports: OrchestratorPorts<Tx>,
  tx: Tx,
  run: ManagedLaunch,
) {
  const execution = await ports.store.loadRun(tx, run.view.launch, false);
  if (!execution?.rollout) return null;
  const facts = await ports.facts.ofArtifact(tx, run.artifact);
  if (isFactReadRefused(facts)) return null;
  const verified = await checkedRollout(ports, facts, execution);
  if ("refused" in verified) return null;
  const content = await ports.content
    .read(verified.rolloutHash)
    .catch(() => null);
  if (content?.kind !== "found") return null;
  const policy = parseRollout(content.bytes);
  return policy.success ? policy.data : null;
}

export async function prepareLaunch<Tx>(
  ports: OrchestratorPorts<Tx>,
  tx: Tx,
  run: ManagedLaunch,
): Promise<ManagedLaunch> {
  const now = ports.clock.now();
  const hold = (next: ManagedLaunch, reason: string) =>
    withPending(
      { ...next, dueAt: null, view: { ...next.view, stage: "held" } },
      ports.ids.next(),
      "configuration",
      reason,
      ["recheck"],
    );
  if (await ports.store.isArtifactArchived(tx, run.artifact))
    return {
      ...run,
      dueAt: addMinutes(now, 1),
      view: { ...run.view, reason: "The artifact is archived." },
    };
  const policy = await verifiedPolicy(ports, tx, run);
  if (policy === null)
    return hold(run, "The approved rollout files cannot be verified.");
  const view = {
    ...run.view,
    area: policy.area,
    service: policy.service,
    environment: policy.environment,
  };
  const loaded = await readServices(ports);
  const guardrail = isProblems(loaded)
    ? undefined
    : loaded.find((service) => service.id === policy.service)?.launchGuardrail;
  const { window, interval } = launchSchedule(policy);
  if (
    guardrail === undefined ||
    addMinutes(now, window) === null ||
    addMinutes(now, interval) === null ||
    ports.capabilities === undefined
  )
    return hold(
      { ...run, view, policy },
      "The launch service, schedule or providers are not configured.",
    );
  const candidate = { ...run, view, policy, guardrail };
  const waiting = queueBlock(candidate, await ports.store.managedLaunches(tx));
  if (waiting !== null)
    return {
      ...candidate,
      dueAt: addMinutes(now, 1 / 60),
      view: { ...view, reason: waiting },
    };
  return {
    ...candidate,
    claimed: true,
    view: { ...view, stage: "starting", pending: null, reason: null },
  };
}
