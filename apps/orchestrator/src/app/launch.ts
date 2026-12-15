import { approvedVersions, isRefusedApproval } from "../domain/approval.ts";
import { launchAlertOperationId } from "../domain/alert-operation.ts";
import { interpretPlugin } from "../domain/capability-plugins.ts";
import type { ExperimentHistory } from "../domain/experiment-guard.ts";
import { isFactReadRefused, type Event } from "../domain/facts.ts";
import {
  equalLaunchValue,
  decideLaunch,
  launchRequest,
  replayDecisions,
  validateLaunchFact,
  type LaunchPolicy,
  type LaunchConfig,
  type ReplayRecord,
} from "../domain/launch.ts";
import type { Capability } from "@quatilo/contracts";
import type {
  AlertDigest,
  CapabilityPlugins,
  Clock,
  ContentStore,
  Facts,
  Ids,
  OrchestratorStore,
} from "../ports.ts";

function checkAlert(event: Event, digest: AlertDigest): void {
  if (event.type !== "launch.action-requested") return;
  const payload = event.payload as Record<string, unknown>;
  const request = payload.request as Record<string, unknown>;
  if (request.capability !== "alerts") return;
  const data = request.data as Record<string, string>;
  if (
    data.operationId !==
    launchAlertOperationId(
      payload.launch as string,
      "breach",
      data.alertId as string,
      digest.digest(data.message as string),
    )
  )
    throw new Error("alert operation does not match its message");
}

export function replayLaunchFacts(
  history: readonly Event[],
  digest: AlertDigest,
) {
  const started = history[0];
  const payload = started?.payload as Record<string, unknown> | undefined;
  if (started?.type !== "launch.started" || typeof payload?.launch !== "string")
    throw new Error("launch history has no start");
  const launch = payload.launch;
  const snapshot = payload.policy as Record<string, unknown>;
  const policy: LaunchPolicy = {
    stages: snapshot.stages as number[],
    experiment: snapshot.experiment !== null,
    threshold: snapshot.threshold as number,
    maxAgeMs: snapshot.maxAgeMs as number,
  };
  let records: ReplayRecord[] = [];
  const observations = new Map<string, Event>();
  const unconsumedMetrics = new Set<string>();
  const actionIntents = new Map<string, Event>();
  const actionObservations = new Map<string, Event>();
  const exposures = new Map<string, string>();
  const seen = new Set<string>();
  for (const event of history) {
    validateLaunchFact(launch, event);
    checkAlert(event, digest);
    if (typeof event.id !== "string" || seen.has(event.id))
      throw new Error("duplicate or invalid fact identity");
    seen.add(event.id);
    const value = event.payload as Record<string, unknown>;
    if (
      value.policyVersion !== payload.policyVersion ||
      event.artifact !== started.artifact
    )
      throw new Error("launch history policy mismatch");
    if (event.type === "launch.action-requested") {
      actionIntents.set(value.key as string, event);
      const request = value.request as { data: { operationId: string } };
      records = [
        ...records,
        {
          kind: "requested",
          key: value.key as string,
          operationId: request.data.operationId,
        },
      ];
    } else if (event.type === "launch.action-observed") {
      const key = value.key as string;
      if (key.startsWith("flag:") && value.outcome === "confirmed")
        exposures.set(key, event.time as string);
      const intent = actionIntents.get(key);
      const observed = actionObservations.get(key);
      if (!intent || !observed)
        throw new Error("action outcome has no observation");
      const observedPayload = observed.payload as {
        observation: { result: unknown };
      };
      const observedResult = observedPayload.observation.result;
      if (
        value.outcome !== "confirmed" &&
        (typeof observedResult !== "object" ||
          observedResult === null ||
          !("unavailable" in observedResult))
      )
        throw new Error("action failure is not supported by its observation");
      if (value.outcome === "confirmed") {
        const request = (
          intent.payload as {
            request: {
              capability: Capability;
              operation: string;
              data: Record<string, unknown>;
            };
          }
        ).request;
        const observation = observed.payload as {
          operation: string;
          observation: { capability: Capability; result: unknown };
        };
        const result = interpretPlugin(
          {
            capability: request.capability,
            operation: observation.operation,
            data: request.data,
            now: observed.time as string,
            maxAgeMs: policy.maxAgeMs,
          },
          {
            capability: observation.observation.capability,
            version: 1,
            operation: observation.operation,
            data: observation.observation.result,
          },
          true,
        );
        if (result.kind !== "ok")
          throw new Error(
            "action confirmation is not supported by its observation",
          );
      }
      records = [
        ...records,
        {
          kind: "answered",
          key: value.key as string,
          operationId: value.operationId as string,
          outcome: value.outcome as "confirmed" | "failed" | "unknown",
        },
      ];
    } else if (event.type === "launch.observed") {
      observations.set(event.id, event);
      actionObservations.set(value.key as string, event);
      {
        const observed = event.payload as {
          key: string;
          observation: {
            capability: string;
            request?: Record<string, unknown>;
            result: Record<string, unknown>;
          };
        };
        if (observed.observation.capability !== "metrics") continue;
        unconsumedMetrics.add(event.id);
        const match = /^metric:(\d+(?:\.\d+)?)$/.exec(observed.key);
        if (!match) throw new Error("invalid metric stage");
        const result = observed.observation.result;
        const request = observed.observation.request;
        if (
          !request ||
          request.metric !== snapshot.metric ||
          request.service !== snapshot.service ||
          request.environment !== snapshot.environment ||
          Date.parse(request.windowEnd as string) -
            Date.parse(request.windowStart as string) !==
            snapshot.windowMs ||
          Date.parse(request.windowEnd as string) >
            Date.parse(event.time as string)
        )
          throw new Error("metric request differs from approved policy");
        if (
          !("unavailable" in result) &&
          interpretPlugin(
            {
              capability: "metrics",
              operation: "observe",
              data: request,
              now: event.time as string,
              maxAgeMs: policy.maxAgeMs,
            },
            {
              capability: "metrics",
              version: 1,
              operation: "observe",
              data: result,
            },
            true,
          ).kind !== "ok"
        )
          throw new Error("metric observation differs from its request");
        const exposure = exposures.get(`flag:${match[1]}`);
        const metric =
          "unavailable" in result ||
          !exposure ||
          Date.parse(request.windowStart as string) < Date.parse(exposure)
            ? null
            : {
                value: result.value as number,
                observedAt: result.observedAt as string,
                evaluatedAt: event.time as string,
              };
        records = [
          ...records,
          { kind: "metric", stage: Number(match[1]), metric },
        ];
      }
    } else if (event.type === "launch.decision-made") {
      const inputs = value.inputs as string[];
      if (
        inputs.length !== unconsumedMetrics.size ||
        new Set(inputs).size !== inputs.length ||
        inputs.some((id) => !observations.has(id) || !unconsumedMetrics.has(id))
      )
        throw new Error("decision inputs do not match metric observations");
      unconsumedMetrics.clear();
      records = [
        ...records,
        {
          kind: "decision",
          decision: value.decision as Extract<
            ReplayRecord,
            { kind: "decision" }
          >["decision"],
          evaluatedAt: value.evaluatedAt as string,
        },
      ];
    }
  }
  const replay = replayDecisions(policy, records);
  const finished = history.filter((event) => event.type === "launch.finished");
  if (finished.length > 1) throw new Error("launch finished more than once");
  const hasPersonRequest = history.some(
    (event) => event.type === "launch.person-requested",
  );
  if (finished.length) {
    const outcome = (finished[0]?.payload as { outcome?: string } | undefined)
      ?.outcome;
    const expected = decideLaunch(
      policy,
      replay.state,
      replay.metrics,
      finished[0]?.time as string,
    );
    if (
      hasPersonRequest ||
      (outcome === "healthy"
        ? expected.kind !== "finished"
        : expected.kind !== "rolled-back")
    )
      throw new Error("launch completion is not supported by its decisions");
    return {
      ...replay,
      outcome:
        outcome === "healthy"
          ? ("finished" as const)
          : ("rolled-back" as const),
    };
  }
  return {
    ...replay,
    outcome: hasPersonRequest ? ("hold" as const) : ("going" as const),
  };
}

export async function recordLaunchFact<Tx>(
  ports: Readonly<{
    store: OrchestratorStore<Tx>;
    facts: Facts<Tx>;
    alertDigest: AlertDigest;
    content: ContentStore;
  }>,
  event: Event,
  approvedVersion: string,
): Promise<"recorded" | "existing"> {
  const payload = event.payload as Record<string, unknown>;
  const launch = payload?.launch;
  if (typeof launch !== "string" || typeof event.artifact !== "string")
    throw new Error("invalid launch fact identity");
  validateLaunchFact(launch, event);
  checkAlert(event, ports.alertDigest);
  const artifact = event.artifact;
  return ports.store.transaction(async (tx) => {
    await ports.store.lockLaunch(tx, launch);
    const history = await ports.store.launchHistory(tx, launch);
    for (const entry of history) {
      validateLaunchFact(launch, entry);
      checkAlert(entry, ports.alertDigest);
    }
    const started = history.find((entry) => entry.type === "launch.started");
    if (event.type !== "launch.started") {
      const startPayload = started?.payload as
        | Record<string, unknown>
        | undefined;
      if (
        !started ||
        started.artifact !== artifact ||
        startPayload?.policyVersion !== payload.policyVersion ||
        startPayload?.approvedVersion !== approvedVersion
      )
        throw new Error("launch policy or approval does not match its start");
    }
    if (
      event.type === "launch.started" ||
      event.type === "launch.action-requested"
    ) {
      if (
        event.type === "launch.started" &&
        payload.approvedVersion !== approvedVersion
      )
        throw new Error("launch approval does not match its start");
      const facts = await ports.facts.ofArtifact(tx, artifact);
      if (isFactReadRefused(facts))
        throw new Error("launch approval facts were refused");
      const approval = approvedVersions(facts);
      if (isRefusedApproval(approval))
        throw new Error("launch approval is missing or stale");
      const version = approval.versions.find(
        (item) => `${item.name}/${item.version}` === approvedVersion,
      );
      const origin =
        event.type === "launch.started"
          ? payload
          : (started?.payload as Record<string, unknown>);
      const file = version?.files.find(
        (item) => item.path === origin.policyFile,
      );
      if (!file) throw new Error("approved launch policy file is missing");
      const content = await ports.content.read(file.hash);
      if (content.kind !== "found")
        throw new Error("approved launch policy is unavailable");
      let approved: unknown;
      try {
        approved = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(content.bytes),
        );
      } catch {
        throw new Error("approved launch policy is invalid");
      }
      if (!equalLaunchValue(approved, origin.policy))
        throw new Error("launch policy differs from the approved file");
    }
    const duplicate = history.find((entry) => entry.id === event.id);
    if (duplicate) {
      if (!equalLaunchValue(duplicate, event))
        throw new Error("conflicting fact identity");
      return { commit: false, result: "existing" as const };
    }
    if (event.type === "launch.started" && started)
      throw new Error("launch already started");
    if (
      event.type === "launch.decision-made" ||
      event.type === "launch.finished"
    )
      replayLaunchFacts([...history, event], ports.alertDigest);
    if (event.type === "launch.action-requested") {
      const previous = history.find((entry) => {
        const value = entry.payload as Record<string, unknown> | undefined;
        return entry.type === event.type && value?.key === payload.key;
      });
      if (previous) {
        const prior = previous.payload as Record<string, unknown>;
        if (!equalLaunchValue(prior.request, payload.request))
          throw new Error("conflicting launch action");
        return { commit: false, result: "existing" as const };
      }
      const startPayload = started?.payload as { policy: LaunchConfig };
      const config = startPayload.policy;
      const request = payload.request as { data: { operationId: string } };
      const expected = launchRequest(
        config,
        payload.key as string,
        request.data.operationId,
      );
      if (!expected || !equalLaunchValue(expected, payload.request))
        throw new Error("action differs from the approved policy");
      const replay = replayLaunchFacts(history, ports.alertDigest);
      const decision = decideLaunch(
        { ...config, experiment: config.experiment !== null },
        replay.state,
        replay.metrics,
        event.time as string,
      );
      const permitted =
        decision.kind === "action"
          ? decision.key === payload.key && decision.action.kind === "request"
          : decision.kind === "protect" &&
            decision.actions.some(
              (item) =>
                item.key === payload.key && item.action.kind === "request",
            );
      if (
        !permitted ||
        (decision.kind !== "protect" &&
          history.some((item) => item.type === "launch.person-requested"))
      )
        throw new Error("action is not permitted by the recorded decision");
    }
    if (event.type === "launch.person-requested") {
      const prior = history.find(
        (entry) =>
          entry.type === event.type &&
          (entry.payload as Record<string, unknown>)?.key === payload.key,
      );
      if (prior) return { commit: false, result: "existing" as const };
    }
    if (event.type === "launch.action-observed") {
      const intent = history.find(
        (entry) =>
          entry.type === "launch.action-requested" &&
          (entry.payload as Record<string, unknown>)?.key === payload.key,
      );
      const request = (
        intent?.payload as
          | { request?: { data?: { operationId?: string } } }
          | undefined
      )?.request;
      if (!request || request.data?.operationId !== payload.operationId)
        throw new Error("action result has no matching intent");
      const prior = history.findLast(
        (entry) =>
          entry.type === event.type &&
          (entry.payload as Record<string, unknown>)?.key === payload.key,
      );
      const previous = prior?.payload as Record<string, unknown> | undefined;
      if (
        previous?.operationId !== undefined &&
        previous.operationId !== payload.operationId
      )
        throw new Error("conflicting action result");
      if (previous?.outcome === "confirmed")
        return { commit: false, result: "existing" as const };
      replayLaunchFacts([...history, event], ports.alertDigest);
    }
    await ports.facts.write(tx, [event]);
    await ports.store.projectLaunch(tx, launch, event);
    return { commit: true, result: "recorded" as const };
  });
}

export async function invokeLaunchAction<Tx>(
  ports: Readonly<{
    store: OrchestratorStore<Tx>;
    facts: Facts<Tx>;
    alertDigest: AlertDigest;
    content: ContentStore;
    capabilities: CapabilityPlugins;
    clock: Clock;
    ids: Ids;
  }>,
  intent: Event,
  approvedVersion: string,
  maxAgeMs: number,
): Promise<"confirmed" | "hold"> {
  if (intent.type !== "launch.action-requested")
    throw new Error("expected action intent");
  const payload = intent.payload as Record<string, unknown>;
  const launch = payload.launch as string;
  const key = payload.key as string;
  const request = payload.request as {
    capability: Capability;
    operation: string;
    data: Record<string, string>;
  };
  const experimentHistory = payload.experimentHistory as
    | ExperimentHistory
    | undefined;
  const status = await recordLaunchFact(ports, intent, approvedVersion);
  const history = await ports.store.transaction(async (tx) => {
    await ports.store.lockLaunch(tx, launch);
    return {
      commit: false,
      result: await ports.store.launchHistory(tx, launch),
    };
  });
  const latestIntent = history.findLast(
    (event) => event.type === "launch.action-requested",
  );
  if (
    status === "recorded" &&
    latestIntent?.id !== intent.id &&
    !["alert", "disable", "rollback"].includes(key)
  )
    return "hold";
  if (
    history.some((event) => event.type === "launch.person-requested") &&
    !["alert", "disable", "rollback"].includes(key)
  )
    return "hold";
  const last = history.findLast(
    (event) =>
      event.type === "launch.action-observed" &&
      (event.payload as Record<string, unknown>)?.key === key,
  );
  const previous = last?.payload as Record<string, unknown> | undefined;
  if (previous?.outcome === "confirmed") return "confirmed";
  if (previous?.outcome === "failed") return "hold";
  const data = request.data;
  const observedData =
    request.capability === "deploy"
      ? data
      : request.capability === "flags"
        ? {
            flag: data.flag,
            environment: data.environment,
            operationId: data.operationId,
          }
        : request.capability === "experiments"
          ? { experiment: data.experiment, operationId: data.operationId }
          : { alertId: data.alertId, operationId: data.operationId };
  const operation = status === "existing" ? "observe" : request.operation;
  const callData = status === "existing" ? observedData : data;
  let answer: Awaited<ReturnType<CapabilityPlugins["invoke"]>>;
  try {
    answer = await ports.capabilities.invoke({
      capability: request.capability,
      operation,
      data: callData,
      now: ports.clock.now(),
      maxAgeMs,
      ...(experimentHistory ? { experimentHistory } : {}),
    });
  } catch {
    answer = { kind: "hold", reason: "failed", effectMayHaveHappened: true };
  }
  const common = { launch, policyVersion: payload.policyVersion };
  const make = (type: string, detail: Record<string, unknown>): Event => ({
    id: ports.ids.next(),
    type,
    version: 1,
    time: ports.clock.now(),
    producer: "orchestrator",
    actor: { kind: "component", id: "orchestrator" },
    artifact: intent.artifact,
    payload: { ...common, ...detail },
  });
  const reason =
    answer.kind === "ok"
      ? null
      : answer.reason === "not-configured"
        ? "missing"
        : answer.reason === "invalid-request" ||
            answer.reason === "invalid-response"
          ? "invalid"
          : answer.reason;
  await recordLaunchFact(
    ports,
    make("launch.observed", {
      key,
      operation,
      observation: {
        capability: request.capability,
        result: answer.kind === "ok" ? answer.data : { unavailable: reason },
      },
    }),
    approvedVersion,
  );
  const outcome =
    answer.kind === "ok"
      ? "confirmed"
      : status === "existing" || answer.effectMayHaveHappened
        ? "unknown"
        : "failed";
  await recordLaunchFact(
    ports,
    make("launch.action-observed", {
      key,
      operationId: data.operationId,
      outcome,
    }),
    approvedVersion,
  );
  if (outcome !== "confirmed") {
    const started = history.find((event) => event.type === "launch.started");
    const policy = (
      started?.payload as { policy?: { responsible?: string } } | undefined
    )?.policy;
    await recordLaunchFact(
      ports,
      make("launch.person-requested", {
        key: `action:${key}`,
        reason: reason ?? "unknown",
        responsible: policy?.responsible,
      }),
      approvedVersion,
    );
  }
  return outcome === "confirmed" ? "confirmed" : "hold";
}
