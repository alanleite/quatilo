// One pass of the merge watcher over every run in its merge step
// (docs/architecture/orchestrator.md, "Merge"; specs/016-orchestrator/
// research.md R6). The code host is observed outside any transaction; each
// decision is taken on the run as it is now, locked, and is dropped when the
// run changed since it was read. A merge is recorded as started before the
// code host is asked, and its answer after.
import { parseRollout } from "@quatilo/contracts";
import { approvedVersions } from "../domain/approval.ts";
import {
  interpretPlugin,
  pluginFailure,
} from "../domain/capability-plugins.ts";
import { isFactReadRefused, type FactReadRefused } from "../domain/facts.ts";
import type { Decided } from "../domain/decisions.ts";
import {
  decideMerge,
  isUnreachable,
  type MergeAction,
  type MergeObservation,
  mergeAnswered,
  updateAnswered,
} from "../domain/merge.ts";
import {
  currentStep,
  type ExecutionRun,
  waitingForRolloutCheck,
} from "../domain/run.ts";
import { isProblems, type Service } from "../domain/workspace.ts";
import {
  contextOf,
  checkedRollout,
  dispatchIfNeeded,
  type OrchestratorPorts,
  perform,
  readOptions,
  readServices,
} from "./context.ts";

const inMerge = (run: ExecutionRun | null): run is ExecutionRun =>
  run !== null &&
  (run.state === "going" || waitingForRolloutCheck(run)) &&
  run.merge !== null &&
  currentStep(run)?.kind === "merge";

async function observe<Tx>(
  ports: OrchestratorPorts<Tx>,
  run: ExecutionRun,
): Promise<MergeObservation["entries"]> {
  const merge = run.merge;
  if (merge === null) return [];
  const [services, options] = await Promise.all([
    readServices(ports),
    readOptions(ports),
  ]);
  const invalid = [
    ...(isProblems(services) ? services.problems : []),
    ...(isProblems(options) ? options.problems : []),
  ];
  if (invalid.length > 0) {
    const seen = {
      unreachable: `the workspace is invalid: ${invalid.join("; ")}`,
    };
    return merge.observed
      ? merge.pulls.map((p) => ({
          service: p.service,
          repository: p.repository,
          seen,
        }))
      : [{ service: "services", repository: "", seen }];
  }
  if (merge.observed)
    return Promise.all(
      merge.pulls.map(async (p) => ({
        service: p.service,
        repository: p.repository,
        seen: await ports.codeHost.read(p.repository, p.number),
      })),
    );
  return Promise.all(
    (services as readonly Service[]).map(async (s) => ({
      service: s.id,
      repository: s.repository,
      ...(s.merge === undefined
        ? {}
        : { policy: { method: s.merge.method, base: s.branch } }),
      seen: await (run.execution.rollout === undefined
        ? ports.codeHost.findOpen(s.repository, run.branch, s.branch)
        : ports.codeHost.discover(s.repository, run.branch, s.branch)),
    })),
  );
}

type RolloutCheck = NonNullable<MergeObservation["rollout"]>;

async function observeRollout<Tx>(
  ports: OrchestratorPorts<Tx>,
  run: ExecutionRun,
): Promise<RolloutCheck> {
  const identity = run.rollout;
  if (identity === undefined || ports.capabilities === undefined)
    return {
      kind: "blocked",
      reason: "the rollout resource check is not configured",
    };
  const read = await ports.content.read(identity.rolloutHash).catch(() => ({
    kind: "missing" as const,
  }));
  if (read.kind !== "found")
    return { kind: "blocked", reason: "the approved rollout cannot be read" };
  const parsed = parseRollout(read.bytes);
  if (!parsed.success)
    return { kind: "blocked", reason: "the approved rollout is invalid" };
  const generation = await ports.capabilities.generation().catch(() => null);
  if (generation === null)
    return { kind: "blocked", reason: "the capability configuration changed" };
  const policy = parsed.data;
  const requests = [
    {
      capability: "flags" as const,
      data: { flag: policy.flag, environment: policy.environment },
    },
    ...[policy.productMetric, ...policy.protectionMetrics].map((metric) => ({
      capability: "metrics" as const,
      data: {
        metric: metric.name,
        service: policy.service,
        environment: policy.environment,
      },
    })),
  ];
  const observed: { capability: "flags" | "metrics"; data: unknown }[] = [];
  for (const request of requests) {
    const result = await ports.capabilities
      .invoke({
        ...request,
        operation: "exists",
        now: ports.clock.now(),
        maxAgeMs: 60_000,
      })
      .catch(() => pluginFailure("failed", false));
    if (result.kind !== "ok")
      return {
        kind: "blocked",
        reason: `a rollout resource check failed: ${result.reason}`,
      };
    const validated = interpretPlugin(
      {
        ...request,
        operation: "exists",
        now: ports.clock.now(),
        maxAgeMs: 60_000,
      },
      {
        capability: request.capability,
        version: 1,
        operation: "exists",
        data: result.data,
      },
      false,
    );
    if (validated.kind !== "ok")
      return {
        kind: "blocked",
        reason: `a rollout resource check failed: ${validated.reason}`,
      };
    if ((result.data as { existence?: unknown }).existence !== "present")
      return {
        kind: "blocked",
        reason: "a required rollout resource is absent",
      };
    observed.push({ capability: request.capability, data: result.data });
  }
  if ((await ports.capabilities.generation().catch(() => null)) !== generation)
    return { kind: "blocked", reason: "the capability configuration changed" };
  return { kind: "checked", generation, observed };
}

/** Decides once on what was observed; null when the run changed meanwhile. */
async function decide<Tx>(
  ports: OrchestratorPorts<Tx>,
  read: ExecutionRun,
  entries: MergeObservation["entries"],
  rollout: RolloutCheck | undefined,
): Promise<MergeAction | FactReadRefused | null> {
  return ports.store.transaction<MergeAction | FactReadRefused | null>(
    async (tx) => {
      const run = await ports.store.loadRun(tx, read.id, true);
      if (run === null || run.revision !== read.revision || !inMerge(run))
        return { commit: false, result: null };
      const facts = await ports.facts.ofArtifact(tx, run.artifact);
      if (isFactReadRefused(facts)) return { commit: false, result: facts };
      let approval = approvedVersions(facts);
      let checked = rollout;
      if (run.execution.rollout !== undefined) {
        const identity = await checkedRollout(ports, facts, run);
        if ("refused" in identity) {
          if (run.merge?.pulls.some((pull) => pull.state === "merging"))
            approval = identity;
          checked = { kind: "blocked", reason: identity.refused };
        } else if (checked?.kind === "checked") {
          const generation = await ports.capabilities
            ?.generation()
            .catch(() => null);
          const now = ports.clock.now();
          if (
            generation !== checked.generation ||
            checked.observed.some(({ data }) => {
              const at = (data as { observedAt?: unknown }).observedAt;
              const age =
                typeof at === "string"
                  ? Date.parse(now) - Date.parse(at)
                  : Number.NaN;
              return !Number.isFinite(age) || age < 0 || age > 60_000;
            })
          )
            checked = {
              kind: "blocked",
              reason: "the rollout resource check became stale",
            };
        }
      }
      const merged = decideMerge(
        run,
        { entries, approval, rollout: checked },
        contextOf(ports),
      );
      const decided = await dispatchIfNeeded(ports, tx, merged, null);
      if (isFactReadRefused(decided)) return { commit: false, result: decided };
      await perform(ports, tx, run, decided);
      return { commit: true, result: merged.action };
    },
  );
}

/** Records an answer of the code host on the run as it is now. */
async function record<Tx>(
  ports: OrchestratorPorts<Tx>,
  runId: string,
  decide: (run: ExecutionRun, refusedApproval?: string) => Decided,
  checkApproval = false,
  attempt?: string,
): Promise<void> {
  await ports.store.transaction(async (tx) => {
    const run = await ports.store.loadRun(tx, runId, true);
    if (run === null) return { commit: false, result: null };
    if (
      run.execution.rollout !== undefined &&
      attempt !== undefined &&
      !run.merge?.pulls.some(
        (pull) => pull.state === "merging" && pull.checked?.attempt === attempt,
      )
    )
      return { commit: false, result: null };
    let refusedApproval: string | undefined;
    if (checkApproval && run.execution.rollout !== undefined) {
      const facts = await ports.facts.ofArtifact(tx, run.artifact);
      if (isFactReadRefused(facts)) return { commit: false, result: null };
      const identity = await checkedRollout(ports, facts, run);
      if ("refused" in identity) refusedApproval = identity.refused;
    }
    const decided = decide(run, refusedApproval);
    await perform(ports, tx, run, decided);
    return { commit: true, result: null };
  });
}

/** Performs an update or a merge and records its answer; true when a merge merged. */
async function act<Tx>(
  ports: OrchestratorPorts<Tx>,
  runId: string,
  action: MergeAction,
): Promise<boolean> {
  if (action.kind === "none") return false;
  if (action.kind === "update") {
    const answer = await ports.codeHost.updateBranch(
      action.repository,
      action.number,
      action.head,
    );
    await record(ports, runId, (run) =>
      updateAnswered(run, action.service, answer, contextOf(ports)),
    );
    return false;
  }
  const answer = await ports.codeHost.merge(
    action.repository,
    action.number,
    action.head,
    action.policy,
  );
  if ("unknown" in answer)
    ports.report(
      `the merge of ${action.repository} #${action.number} has an unknown outcome (${answer.unknown}); it is checked before anything else`,
    );
  await record(
    ports,
    runId,
    (run, refusedApproval) =>
      mergeAnswered(
        run,
        action.service,
        answer,
        contextOf(ports),
        refusedApproval,
      ),
    true,
    action.attempt,
  );
  return "merged" in answer;
}

/** Watches one run until it has nothing to do now; at most one step per pull request and one more. */
export async function watchRun<Tx>(
  ports: OrchestratorPorts<Tx>,
  runId: string,
): Promise<undefined | FactReadRefused> {
  for (let round = 0; round < 32; round += 1) {
    const read = await ports.store.transaction<
      ExecutionRun | FactReadRefused | null
    >(async (tx) => {
      const run = await ports.store.loadRun(tx, runId, false);
      if (!inMerge(run)) return { commit: false, result: run };
      const facts = await ports.facts.ofArtifact(tx, run.artifact);
      return { commit: false, result: isFactReadRefused(facts) ? facts : run };
    });
    if (isFactReadRefused(read)) return read;
    if (!inMerge(read)) return;
    const entries = await observe(ports, read);
    const rollout =
      read.execution.rollout === undefined ||
      read.merge?.pulls.some((pull) => pull.state === "merging")
        ? undefined
        : await observeRollout(ports, read);
    for (const e of entries)
      if (isUnreachable(e.seen))
        ports.report(
          `run ${runId}: the code host cannot be read for ${e.service}: ${e.seen.unreachable}`,
        );
    const action = await decide(ports, read, entries, rollout);
    if (isFactReadRefused(action)) return action;
    if (action === null) continue;
    const merged = await act(ports, runId, action);
    if (
      !merged &&
      (action.kind !== "none" ||
        !read.merge?.pulls.some((pull) => pull.state === "merging"))
    )
      return;
  }
}

/** One pass over every run in its merge step; a defect in one run does not stop the others. */
export async function watchMerges<Tx>(
  ports: OrchestratorPorts<Tx>,
): Promise<undefined | FactReadRefused> {
  for (const id of await ports.store.runsInMerge()) {
    try {
      const result = await watchRun(ports, id);
      if (isFactReadRefused(result)) return result;
    } catch (error) {
      const message = (error as { message?: unknown } | null)?.message;
      ports.report(
        `run ${id}: the merge watcher met a defect: ${typeof message === "string" ? message : String(error)}`,
      );
    }
  }
}
