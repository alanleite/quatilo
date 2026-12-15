import { launchAlertOperationId } from "../domain/alert-operation.ts";
import type { ExperimentHistory } from "../domain/experiment-guard.ts";
import type { Event } from "../domain/facts.ts";
import {
  decideLaunch,
  launchRequest,
  type LaunchConfig,
  type LaunchPolicy,
} from "../domain/launch.ts";
import type {
  AlertDigest,
  CapabilityPlugins,
  Clock,
  ContentStore,
  Facts,
  Ids,
  OrchestratorStore,
} from "../ports.ts";
import {
  invokeLaunchAction,
  recordLaunchFact,
  replayLaunchFacts,
} from "./launch.ts";

type Ports<Tx> = Readonly<{
  store: OrchestratorStore<Tx>;
  facts: Facts<Tx>;
  content: ContentStore;
  alertDigest: AlertDigest;
  capabilities: CapabilityPlugins;
  clock: Clock;
  ids: Ids;
}>;
export async function runLaunch<Tx>(
  ports: Ports<Tx>,
  start: Event,
  approvedVersion: string,
  experimentHistory: ExperimentHistory,
): Promise<"finished" | "rolled-back" | "hold"> {
  await recordLaunchFact(ports, start, approvedVersion);
  const initial = start.payload as {
    launch: string;
    policyVersion: string;
    policy: LaunchConfig;
  };
  const { launch, policyVersion, policy: config } = initial;
  const policy: LaunchPolicy = {
    ...config,
    experiment: config.experiment !== null,
  };
  const make = (type: string, detail: Record<string, unknown>): Event => ({
    id: ports.ids.next(),
    type,
    version: 1,
    time: ports.clock.now(),
    producer: "orchestrator",
    actor: { kind: "component", id: "orchestrator" },
    artifact: start.artifact,
    payload: { launch, policyVersion, ...detail },
  });
  const historyOf = () =>
    ports.store.transaction(async (tx) => ({
      commit: false,
      result: await ports.store.launchHistory(tx, launch),
    }));
  const person = (key: string, reason: string) =>
    recordLaunchFact(
      ports,
      make("launch.person-requested", {
        key,
        reason,
        responsible: config.responsible,
      }),
      approvedVersion,
    );
  const action = async (key: string, history: readonly Event[]) => {
    const prior = history.find(
      (event) =>
        event.type === "launch.action-requested" &&
        (event.payload as { key?: unknown }).key === key,
    );
    if (prior)
      return invokeLaunchAction(ports, prior, approvedVersion, config.maxAgeMs);
    const operationId =
      key === "alert"
        ? launchAlertOperationId(
            launch,
            "breach",
            config.alertId,
            ports.alertDigest.digest(config.alertMessage),
          )
        : `${launch}:${key}`;
    const request = launchRequest(config, key, operationId);
    if (!request) throw new Error("unknown launch action");
    return invokeLaunchAction(
      ports,
      make("launch.action-requested", {
        key,
        request,
        ...(key === "experiment" ? { experimentHistory } : {}),
      }),
      approvedVersion,
      config.maxAgeMs,
    );
  };

  while (true) {
    const history = await historyOf();
    const replay = replayLaunchFacts(history, ports.alertDigest);
    if (replay.outcome === "finished" || replay.outcome === "rolled-back")
      return replay.outcome;
    const evaluatedAt = ports.clock.now();
    const consumedInputs = new Set(
      history.flatMap((event) =>
        event.type === "launch.decision-made"
          ? ((event.payload as { inputs: string[] }).inputs ?? [])
          : [],
      ),
    );
    const recoveredInputs = history
      .filter(
        (event) =>
          event.type === "launch.observed" &&
          (event.payload as { observation?: { capability?: string } })
            .observation?.capability === "metrics" &&
          typeof event.id === "string" &&
          !consumedInputs.has(event.id),
      )
      .map((event) => event.id as string);
    const decision = decideLaunch(
      policy,
      replay.state,
      replay.metrics,
      evaluatedAt,
    );
    if (
      history.some((event) => event.type === "launch.person-requested") &&
      decision.kind !== "protect"
    )
      return "hold";
    await recordLaunchFact(
      ports,
      make("launch.decision-made", {
        decision,
        inputs: recoveredInputs,
        evaluatedAt,
      }),
      approvedVersion,
    );
    if (decision.kind === "finished" || decision.kind === "rolled-back") {
      await recordLaunchFact(
        ports,
        make("launch.finished", {
          outcome: decision.kind === "finished" ? "healthy" : "rolled-back",
        }),
        approvedVersion,
      );
      return decision.kind;
    }
    if (decision.kind === "hold") {
      await person(`hold:${decision.reason}`, decision.reason);
      return "hold";
    }
    if (decision.kind === "action") {
      if (decision.action.kind === "hold") {
        await person(`action:${decision.key}`, "failed");
        return "hold";
      }
      try {
        if ((await action(decision.key, history)) === "hold") return "hold";
      } catch {
        await person(`action:${decision.key}`, "action-refused");
        return "hold";
      }
      continue;
    }
    if (decision.kind === "protect") {
      let failed = decision.needsPerson;
      for (const step of decision.actions) {
        try {
          if ((await action(step.key, history)) === "hold") failed = true;
        } catch {
          failed = true;
        }
      }
      if (failed) {
        await person("protection", "unconfirmed-protection");
        return "hold";
      }
      continue;
    }
    const consumed = new Set(
      history.flatMap((event) =>
        event.type === "launch.decision-made"
          ? ((event.payload as { inputs: string[] }).inputs ?? [])
          : [],
      ),
    );
    const pending = history.find(
      (event) =>
        event.type === "launch.observed" &&
        (event.payload as { key?: string }).key ===
          `metric:${decision.stage}` &&
        typeof event.id === "string" &&
        !consumed.has(event.id),
    );
    const now = ports.clock.now();
    const exposure = history.findLast(
      (event) =>
        event.type === "launch.action-observed" &&
        (event.payload as { key?: string; outcome?: string }).key ===
          `flag:${decision.stage}` &&
        (event.payload as { outcome?: string }).outcome === "confirmed",
    );
    const data = {
      metric: config.metric,
      service: config.service,
      environment: config.environment,
      windowStart: new Date(Date.parse(now) - config.windowMs).toISOString(),
      windowEnd: now,
    };
    let result: Awaited<ReturnType<CapabilityPlugins["invoke"]>>;
    if (pending) {
      result = { kind: "hold", reason: "failed", effectMayHaveHappened: false };
    } else if (
      !exposure ||
      Date.parse(data.windowStart) < Date.parse(exposure.time as string)
    ) {
      result = {
        kind: "hold",
        reason: "invalid-response",
        effectMayHaveHappened: false,
      };
    } else {
      try {
        result = await ports.capabilities.invoke({
          capability: "metrics",
          operation: "observe",
          data,
          now,
          maxAgeMs: config.maxAgeMs,
        });
      } catch {
        result = {
          kind: "hold",
          reason: "failed",
          effectMayHaveHappened: false,
        };
      }
    }
    const unavailable =
      result.kind === "ok"
        ? null
        : result.reason === "not-configured"
          ? "missing"
          : result.reason === "invalid-request" ||
              result.reason === "invalid-response"
            ? "invalid"
            : result.reason;
    const observation =
      pending ??
      make("launch.observed", {
        key: `metric:${decision.stage}`,
        operation: "observe",
        observation: {
          capability: "metrics",
          request: data,
          result: result.kind === "ok" ? result.data : { unavailable },
        },
      });
    if (!pending) await recordLaunchFact(ports, observation, approvedVersion);
    const metricEvaluatedAt = ports.clock.now();
    const recordedResult = (
      observation.payload as {
        observation: { result: Record<string, unknown> };
      }
    ).observation.result;
    const observationRequest = (
      observation.payload as {
        observation: { request: { windowStart: string } };
      }
    ).observation.request;
    const value =
      "unavailable" in recordedResult ||
      !exposure ||
      Date.parse(observationRequest.windowStart) <
        Date.parse(exposure.time as string)
        ? null
        : (recordedResult as { value: number; observedAt: string });
    const previousMetrics = replay.metrics[decision.stage];
    const metrics = {
      ...replay.metrics,
      [decision.stage]: [
        ...(previousMetrics === undefined
          ? []
          : Array.isArray(previousMetrics)
            ? previousMetrics
            : [previousMetrics]),
        value ? { ...value, evaluatedAt: observation.time as string } : null,
      ],
    };
    const next = decideLaunch(policy, replay.state, metrics, metricEvaluatedAt);
    await recordLaunchFact(
      ports,
      make("launch.decision-made", {
        decision: next,
        inputs: [observation.id],
        evaluatedAt: metricEvaluatedAt,
      }),
      approvedVersion,
    );
  }
}
