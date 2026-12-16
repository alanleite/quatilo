// The API's operations on flows, artifacts and steps, each through the
// ports (specs/007-studio/contracts/api.md).

import type { LaunchChoice } from "@quatilo/contracts";
import { archiveArtifact, unarchiveArtifact } from "../domain/archive.ts";
import type { Json } from "../domain/catalog.ts";
import { isProblems } from "../domain/catalog.ts";
import {
  addComment,
  react,
  renameArtifact,
  reopenStep,
  retryRound,
  saveInput,
  startFlowRun,
} from "../domain/decisions.ts";
import { isRefusal, type Refusal, refusal } from "../domain/errors.ts";
import { launchDecision, launchesOf } from "../domain/launch.ts";
import type { ArtifactSummary } from "../domain/list.ts";
import { encodeCursor } from "../domain/list-cursor.ts";
import { needsAction } from "../domain/list-eligibility.ts";
import type { ListQuery } from "../domain/list-query.ts";
import {
  type ExecutionHold,
  type ReopenOption,
  reopenIds,
  reopenOption,
  reopenRolesOf,
} from "../domain/reopen.ts";
import { startable } from "../domain/requires.ts";
import { resolutionRequest } from "../domain/resolution.ts";
import {
  decideRestart,
  executionRunsOf,
  type RestartMode,
  restartOption,
  restartRolesOf,
} from "../domain/restart.ts";
import type { ReactionKind } from "../domain/rule.ts";
import {
  type CommentAnchor,
  type Artifact,
  type Decided,
  type FlowRun,
  findRun,
  newestRun,
  versionOf,
} from "../domain/run.ts";
import { artifactView, stepView, versionView } from "../domain/view.ts";
import {
  contextOf,
  decideOnRun,
  perform,
  readFlows,
  type StudioPorts,
} from "./context.ts";
import { checkRollout } from "./rollout.ts";

export async function startFlow<Tx>(
  ports: StudioPorts<Tx>,
  person: string,
  flowId: string,
  artifactId: string | null,
): Promise<Readonly<{ artifact: string; flowRun: string }> | Refusal> {
  const loaded = await readFlows(ports);
  if (isRefusal(loaded)) return loaded;
  const flow = loaded.flows.find((f) => f.id === flowId);
  if (flow === undefined)
    return refusal(
      "not-found",
      `no valid flow ${flowId}; GET /flows lists the refused files`,
    );
  const context = await contextOf(ports);
  return ports.store.transaction<
    Readonly<{ artifact: string; flowRun: string }> | Refusal
  >(async (tx) => {
    const artifact =
      artifactId === null
        ? null
        : await ports.store.loadArtifact(tx, artifactId, true);
    if (artifactId !== null && artifact === null)
      return {
        commit: false,
        result: refusal("not-found", `no artifact ${artifactId}`),
      };
    const started = startFlowRun({ artifact, flow, person }, context);
    if (isRefusal(started)) return { commit: false, result: started };
    await perform(ports, tx, started.artifact, started);
    return {
      commit: true,
      result: { artifact: started.artifact, flowRun: started.flowRun },
    };
  });
}

/** The active artifacts, or only the archived ones when `archived`. */
export const listArtifacts = <Tx>(ports: StudioPorts<Tx>, archived = false) =>
  ports.store.transaction(async (tx) => ({
    commit: false,
    result: (await ports.store.listArtifacts(tx, archived)).map((artifact) =>
      artifactView(artifact),
    ),
  }));

export async function listArtifactSummaries<Tx>(
  ports: StudioPorts<Tx>,
  person: string,
  query: ListQuery,
) {
  const roles = query.filters.needsMe ? await ports.roles.rolesOf(person) : [];
  if (isProblems(roles))
    return refusal(
      "workspace-invalid",
      "the workspace's teams cannot be read",
      roles.problems,
    );
  const artifacts: ArtifactSummary[] = [];
  const restartRoles = query.filters.needsMe
    ? restartRolesOf(await ports.workspace.executions())
    : new Map<string, readonly string[]>();
  let position = query.position;
  let ended = false;
  for (
    let batch = 0;
    batch < 5 && !ended && artifacts.length < query.limit;
    batch++
  ) {
    const candidates = await ports.store.transaction(async (tx) => ({
      commit: false,
      result: await ports.store.listCandidates(tx, {
        filters: query.filters,
        position,
        person,
        limit: 100,
      }),
    }));
    if (candidates.length === 0) {
      ended = true;
      break;
    }
    for (const [index, candidate] of candidates.entries()) {
      position = candidate.position;
      const step = candidate.summary.flowRun?.step;
      const pending = [
        ...candidate.stoppedExecutions,
        ...(candidate.summary.pendingLaunches ?? []).map(
          (launch) => launch.execution,
        ),
      ].some((execution) =>
        (roles ?? []).some((role) =>
          (restartRoles.get(execution) ?? []).includes(role),
        ),
      );
      if (
        !query.filters.needsMe ||
        pending ||
        (step !== null &&
          step !== undefined &&
          needsAction({
            state: step.state,
            requiredRoles: candidate.requiredRoles,
            roles: roles ?? [],
            reacted: candidate.reacted,
            actionAvailable: candidate.actionAvailable,
          }))
      ) {
        artifacts.push(candidate.summary);
      }
      if (artifacts.length === query.limit) {
        ended = index === candidates.length - 1 && candidates.length < 100;
        break;
      }
    }
    if (artifacts.length < query.limit && candidates.length < 100) ended = true;
  }
  return {
    artifacts,
    nextCursor:
      ended || position === null ? null : encodeCursor(position, query.filters),
  };
}

/**
 * Archives the artifact, or brings it back when `archive` is false, with its
 * row locked, so a flow run cannot start in between; the change and its fact
 * are written in one transaction.
 */
export async function setArchived<Tx>(
  ports: StudioPorts<Tx>,
  id: string,
  person: string,
  archive: boolean,
): Promise<Decided | Refusal> {
  const now = ports.clock.now();
  const factId = ports.ids.next();
  return ports.store.transaction<Decided | Refusal>(async (tx) => {
    const artifact = await ports.store.loadArtifact(tx, id, true);
    if (artifact === null)
      return {
        commit: false,
        result: refusal("not-found", `no artifact ${id}`),
      };
    const input = { artifact, person, now, id: factId };
    const decided = archive ? archiveArtifact(input) : unarchiveArtifact(input);
    if (isRefusal(decided)) return { commit: false, result: decided };
    if (archive && (await ports.store.hasOngoingWork(tx, id)))
      return {
        commit: false,
        result: refusal(
          "artifact-busy",
          "work or processing remains on the artifact",
        ),
      };
    await perform(ports, tx, id, decided);
    return { commit: true, result: decided };
  });
}

export async function rename<Tx>(
  ports: StudioPorts<Tx>,
  id: string,
  title: string,
  person: string,
) {
  const context = await contextOf(ports);
  return ports.store.transaction<Decided | Refusal>(async (tx) => {
    const artifact = await ports.store.loadArtifact(tx, id, true);
    if (artifact === null)
      return {
        commit: false,
        result: refusal("not-found", `no artifact ${id}`),
      };
    if (artifact.archivedAt !== null)
      return {
        commit: false,
        result: refusal("artifact-archived", "the artifact is archived"),
      };
    const decided = renameArtifact(artifact, title, person, context);
    await perform(ports, tx, id, decided);
    return { commit: true, result: decided };
  });
}

/** What deciding on running again reads: the artifact's execution runs, the person's roles and the roles each execution names. */
async function restartInputs<Tx>(
  ports: StudioPorts<Tx>,
  artifact: string,
  person: string,
) {
  const [events, roles, executions] = await Promise.all([
    ports.artifactEvents.after(artifact, "0"),
    ports.roles.rolesOf(person),
    ports.workspace.executions(),
  ]);
  return {
    runs: executionRunsOf(events),
    roles,
    restartRoles: restartRolesOf(executions),
  };
}

/** Whether the caller may reopen each finished step of the artifact's newest flow run, and why not. */
function reopenOf(
  artifact: Artifact,
  person: string,
  roles: readonly string[] | { problems: readonly string[] } | null,
  reopenRoles: ReadonlyMap<string, readonly string[]>,
  hold: ExecutionHold,
) {
  const newest = newestRun(artifact);
  return (run: FlowRun, stepIndex: number): ReopenOption | undefined =>
    run.id !== newest?.id || run.steps[stepIndex]?.state !== "finished"
      ? undefined
      : isProblems(roles)
        ? {
            canReopen: false as const,
            reason: {
              code: "workspace-invalid",
              message: "the workspace's teams cannot be read",
            },
          }
        : reopenOption({
            artifact,
            run,
            stepIndex,
            person,
            roles: roles ?? [],
            reopenRoles: reopenRoles.get(run.flow.id),
            hold,
          });
}

/**
 * One artifact, with every flow and whether it can start there now, none
 * when the flows cannot be read, and its execution runs with whether the
 * caller may run each again now and why not.
 */
export async function readArtifact<Tx>(
  ports: StudioPorts<Tx>,
  id: string,
  person: string,
) {
  const loaded = await readFlows(ports);
  const flows = isRefusal(loaded) ? [] : loaded.flows;
  const { runs, roles, restartRoles } = await restartInputs(ports, id, person);
  const found = await ports.store.transaction<
    | Refusal
    | (ReturnType<typeof artifactView> &
        Readonly<{ startable: ReturnType<typeof startable> }>)
  >(async (tx) => {
    const artifact = await ports.store.loadArtifact(tx, id, false);
    if (artifact === null)
      return {
        commit: false,
        result: refusal("not-found", `no artifact ${id}`),
      };
    const reopen = reopenOf(
      artifact,
      person,
      roles,
      reopenRolesOf(flows),
      await ports.store.executionHold(tx, id),
    );
    return {
      commit: false,
      result: {
        ...artifactView(artifact, reopen),
        startable: startable(flows, artifact),
      },
    };
  });
  if (isRefusal(found)) return found;
  const held = isProblems(roles) ? [] : (roles ?? []);
  const launches = await ports.store.transaction(async (tx) => ({
    commit: false,
    result: launchesOf(await ports.facts.ofArtifact(tx, id)),
  }));
  return {
    ...found,
    ...(launches.length > 0
      ? {
          launches: launches.map((launch) => ({
            ...launch,
            canDecide:
              !found.archived &&
              !launch.decisionPending &&
              launch.pending !== null &&
              held.some((role) =>
                restartRoles.get(launch.execution)?.includes(role),
              ),
          })),
        }
      : {}),
    executionRuns: runs.map((run) => ({
      ...run,
      execution: { ...run.execution },
      canResolve:
        !found.archived &&
        run.state === "stopped" &&
        !isProblems(roles) &&
        held.some((role) =>
          (restartRoles.get(run.execution.id) ?? []).includes(role),
        ),
      restart: found.archived
        ? {
            canRestart: false,
            reason: {
              code: "artifact-archived",
              message: "the artifact is archived",
            },
          }
        : isProblems(roles)
          ? {
              canRestart: false,
              reason: {
                code: "workspace-invalid",
                message: "the workspace's teams cannot be read",
              },
            }
          : restartOption(
              run,
              runs,
              person,
              held,
              restartRoles.get(run.execution.id),
            ),
    })),
  };
}

export async function decideLaunchRequest<Tx>(
  ports: StudioPorts<Tx>,
  input: Readonly<{
    artifact: string;
    launch: string;
    request: string;
    action: LaunchChoice;
    note: string;
    person: string;
  }>,
) {
  const [roles, files] = await Promise.all([
    ports.roles.rolesOf(input.person),
    ports.workspace.executions(),
  ]);
  if (isProblems(roles))
    return refusal("workspace-invalid", "the workspace's teams cannot be read");
  return ports.store.transaction<Readonly<{ launch: string }> | Refusal>(
    async (tx) => {
      const artifact = await ports.store.loadArtifact(tx, input.artifact, true);
      if (!artifact)
        return {
          commit: false,
          result: refusal("not-found", "no such artifact"),
        };
      if (artifact.archivedAt !== null)
        return {
          commit: false,
          result: refusal("artifact-archived", "the artifact is archived"),
        };
      const fact = launchDecision({
        ...input,
        roles: roles ?? [],
        restartRoles: restartRolesOf(files),
        facts: await ports.facts.ofArtifact(tx, input.artifact),
        id: ports.ids.next(),
        now: ports.clock.now(),
      });
      if (isRefusal(fact)) return { commit: false, result: fact };
      await ports.facts.write(tx, [fact]);
      return { commit: true, result: { launch: input.launch } };
    },
  );
}

/**
 * Records a person's request to run an execution run of the artifact again,
 * with the roles they hold now, after checking it as reading the artifact
 * does; the Orchestrator starts the new run when it reads the fact.
 */
export async function restartExecutionRun<Tx>(
  ports: StudioPorts<Tx>,
  input: Readonly<{
    person: string;
    artifact: string;
    executionRun: string;
    mode: RestartMode;
    note: string | null;
  }>,
): Promise<Readonly<{ executionRun: string; mode: RestartMode }> | Refusal> {
  const { runs, roles, restartRoles } = await restartInputs(
    ports,
    input.artifact,
    input.person,
  );
  if (isProblems(roles))
    return refusal(
      "workspace-invalid",
      "the workspace's teams cannot be read",
      roles.problems,
    );
  const run = runs.find((r) => r.id === input.executionRun);
  const now = ports.clock.now();
  const id = ports.ids.next();
  return ports.store.transaction<
    Readonly<{ executionRun: string; mode: RestartMode }> | Refusal
  >(async (tx) => {
    const artifact = await ports.store.loadArtifact(tx, input.artifact, true);
    if (artifact === null)
      return {
        commit: false,
        result: refusal("not-found", `no artifact ${input.artifact}`),
      };
    if (artifact.archivedAt !== null)
      return {
        commit: false,
        result: refusal("artifact-archived", "the artifact is archived"),
      };
    const facts = await ports.facts.ofArtifact(tx, input.artifact);
    const stopped = facts.some((entry) => {
      if (entry.type !== "execution-run.stopped") return false;
      const runId = (entry.payload as { executionRun?: unknown }).executionRun;
      return !facts.some(
        (end) =>
          end.type === "execution-run.resolved" &&
          (end.payload as { executionRun?: unknown }).executionRun === runId,
      );
    });
    if (stopped)
      return {
        commit: false,
        result: refusal(
          "execution-run-going",
          "a stopped execution holds the artifact",
        ),
      };
    const fact = decideRestart(
      {
        artifact: input.artifact,
        run,
        all: runs,
        person: input.person,
        roles: roles ?? [],
        restartRoles:
          run === undefined ? undefined : restartRoles.get(run.execution.id),
        mode: input.mode,
        note: input.note,
      },
      { now, id },
    );
    if (isRefusal(fact)) return { commit: false, result: fact };
    await ports.facts.write(tx, [fact]);
    return {
      commit: true,
      result: { executionRun: input.executionRun, mode: input.mode },
    };
  });
}

export async function resolveExecutionRun<Tx>(
  ports: StudioPorts<Tx>,
  input: Readonly<{
    artifact: string;
    executionRun: string;
    person: string;
    note: string;
  }>,
) {
  const [roles, files] = await Promise.all([
    ports.roles.rolesOf(input.person),
    ports.workspace.executions(),
  ]);
  if (isProblems(roles))
    return refusal("workspace-invalid", "the workspace's teams cannot be read");
  const restartRoles = restartRolesOf(files);
  const id = ports.ids.next();
  const now = ports.clock.now();
  return ports.store.transaction<Readonly<{ executionRun: string }> | Refusal>(
    async (tx) => {
      const artifact = await ports.store.loadArtifact(tx, input.artifact, true);
      if (artifact === null)
        return {
          commit: false,
          result: refusal("not-found", "no such artifact"),
        };
      if (artifact.archivedAt !== null)
        return {
          commit: false,
          result: refusal("artifact-archived", "the artifact is archived"),
        };
      const facts = await ports.facts.ofArtifact(tx, input.artifact);
      const fact = resolutionRequest({
        facts,
        artifact: input.artifact,
        run: input.executionRun,
        person: input.person,
        roles: roles ?? [],
        restartRoles,
        note: input.note,
        now,
        id,
      });
      if (isRefusal(fact)) return { commit: false, result: fact };
      await ports.facts.write(tx, [fact]);
      return { commit: true, result: { executionRun: input.executionRun } };
    },
  );
}

/** The flow run, read without a lock. */
const readRun = <Tx>(ports: StudioPorts<Tx>, flowRun: string) =>
  ports.store.transaction(async (tx) => {
    const id = await ports.store.artifactOfFlowRun(tx, flowRun);
    const artifact =
      id === null ? null : await ports.store.loadArtifact(tx, id, false);
    return {
      commit: false,
      result: artifact === null ? undefined : findRun(artifact, flowRun),
    };
  });

export async function readStep<Tx>(
  ports: StudioPorts<Tx>,
  person: string,
  flowRun: string,
  step: string,
) {
  const [loaded, roles] = await Promise.all([
    ports.store.transaction(async (tx) => {
      const id = await ports.store.artifactOfFlowRun(tx, flowRun);
      const artifact =
        id === null ? null : await ports.store.loadArtifact(tx, id, false);
      const run = artifact === null ? undefined : findRun(artifact, flowRun);
      const index = run?.flow.steps.findIndex((s) => s.id === step) ?? -1;
      // Only a finished step of the newest run may be reopened, so only
      // then are the executions and the flows read.
      const reopenable =
        artifact !== null &&
        run !== undefined &&
        newestRun(artifact)?.id === run.id &&
        run.steps[index]?.state === "finished";
      return {
        commit: false,
        result: {
          artifact,
          run,
          index,
          hold: reopenable
            ? await ports.store.executionHold(tx, artifact.id)
            : null,
        },
      };
    }),
    ports.roles.rolesOf(person),
  ]);
  const { artifact, run, index, hold } = loaded;
  const callerRoles = isProblems(roles) ? undefined : (roles ?? []);
  const flows = hold === null ? null : await readFlows(ports);
  const reopen =
    artifact === null || run === undefined || hold === null || flows === null
      ? undefined
      : reopenOf(
          artifact,
          person,
          roles,
          reopenRolesOf(isRefusal(flows) ? [] : flows.flows),
          hold,
        )(run, index);
  const view =
    run === undefined
      ? undefined
      : stepView(run, step, person, callerRoles, artifact?.library, reopen);
  return view ?? refusal("not-found", "no such flow run or step");
}

async function findVersion<Tx>(
  ports: StudioPorts<Tx>,
  flowRun: string,
  step: string,
  number: number,
) {
  const run = await readRun(ports, flowRun);
  const index = run?.flow.steps.findIndex((s) => s.id === step) ?? -1;
  const version = run === undefined ? undefined : versionOf(run, index, number);
  return version ?? refusal("not-found", "no such version");
}

export async function readVersion<Tx>(
  ports: StudioPorts<Tx>,
  flowRun: string,
  step: string,
  number: number,
) {
  const version = await findVersion(ports, flowRun, step, number);
  return isRefusal(version) ? version : versionView(version);
}

export async function readFile<Tx>(
  ports: StudioPorts<Tx>,
  flowRun: string,
  step: string,
  number: number,
  path: string,
): Promise<Uint8Array | Refusal> {
  const version = await findVersion(ports, flowRun, step, number);
  if (isRefusal(version)) return version;
  const file = version.files.find((f) => f.path === path);
  if (file === undefined) return refusal("not-found", `no file ${path}`);
  const read = await ports.content.read(file.hash);
  if (read.kind === "found") return read.bytes;
  throw new Error(`the content of ${path} cannot be read: ${read.kind}`);
}

type At = Readonly<{
  person: string;
  flowRun: string;
  step: string;
  version: number;
}>;

export const saveOwnInput = <Tx>(
  ports: StudioPorts<Tx>,
  at: At & Readonly<{ field: string; value: Json }>,
) => decideOnRun(ports, at.flowRun, (a, c) => saveInput(a, at, c));

export const comment = <Tx>(
  ports: StudioPorts<Tx>,
  at: At & Readonly<{ field: string; text: string; anchor?: CommentAnchor }>,
) => decideOnRun(ports, at.flowRun, (a, c) => addComment(a, at, c));

/** Reacts with the roles the person holds now (docs/architecture/studio.md, "What is read live"). */
export async function reactTo<Tx>(
  ports: StudioPorts<Tx>,
  at: At & Readonly<{ kind: ReactionKind; selectionRevision?: number }>,
) {
  const roles = await ports.roles.rolesOf(at.person);
  if (isProblems(roles))
    return refusal(
      "workspace-invalid",
      "the workspace's teams cannot be read",
      roles.problems,
    );
  return decideOnRun(ports, at.flowRun, async (a, c) => {
    const decided = react(a, { ...at, roles: roles ?? [] }, c);
    if (isRefusal(decided) || at.kind !== "approve") return decided;
    const run = findRun(a, at.flowRun);
    const index =
      run?.flow.steps.findIndex((step) => step.id === at.step) ?? -1;
    if (run?.flow.steps[index]?.rollout !== true) return decided;
    const version = versionOf(run, index, at.version);
    const problems = await checkRollout(ports.content, version?.files ?? []);
    try {
      const missing = await ports.content.missing(
        (version?.files ?? []).map((file) => file.hash),
      );
      if (missing.length > 0) problems.push("a version file is not stored");
    } catch {
      problems.push("version files cannot be verified");
    }
    return problems.length === 0
      ? decided
      : refusal(
          "invalid-value",
          "the rollout files cannot be approved",
          problems,
        );
  });
}

export const retry = <Tx>(
  ports: StudioPorts<Tx>,
  at: Readonly<{ person: string; flowRun: string; step: string }>,
) => decideOnRun(ports, at.flowRun, (a, c) => retryRound(a, at, c));

export const readRevision = <Tx>(ports: StudioPorts<Tx>, artifact: string) =>
  ports.store.revision(artifact);

/**
 * Reopens a finished step of the artifact's newest flow run with the
 * person's roles now and the roles the flow names under `reopen` in the
 * workspace now, with the artifact's row locked, so no execution starts
 * from the reopened run's end in between (specs/110-reopen-step).
 */
export async function reopen<Tx>(
  ports: StudioPorts<Tx>,
  input: Readonly<{
    person: string;
    flowRun: string;
    step: string;
    reason: string;
  }>,
): Promise<Readonly<{ artifact: string; flowRun: string }> | Refusal> {
  const [roles, loaded] = await Promise.all([
    ports.roles.rolesOf(input.person),
    readFlows(ports),
  ]);
  if (isProblems(roles))
    return refusal(
      "workspace-invalid",
      "the workspace's teams cannot be read",
      roles.problems,
    );
  const reopenRoles = reopenRolesOf(isRefusal(loaded) ? [] : loaded.flows);
  const context = await contextOf(ports);
  return ports.store.transaction<
    Readonly<{ artifact: string; flowRun: string }> | Refusal
  >(async (tx) => {
    const id = await ports.store.artifactOfFlowRun(tx, input.flowRun);
    const artifact =
      id === null ? null : await ports.store.loadArtifact(tx, id, true);
    const run =
      artifact === null ? undefined : findRun(artifact, input.flowRun);
    if (artifact === null || run === undefined)
      return {
        commit: false,
        result: refusal("not-found", "no such flow run or step"),
      };
    const decided = reopenStep(
      artifact,
      {
        ...input,
        roles: roles ?? [],
        reopenRoles: reopenRoles.get(run.flow.id),
        hold: await ports.store.executionHold(tx, artifact.id),
      },
      {
        ...context,
        ids: [
          ...context.ids,
          ...Array.from({ length: reopenIds(run) }, () => ports.ids.next()),
        ],
      },
    );
    if (isRefusal(decided)) return { commit: false, result: decided };
    await perform(ports, tx, artifact.id, decided);
    return {
      commit: true,
      result: { artifact: decided.artifact, flowRun: decided.flowRun },
    };
  });
}
