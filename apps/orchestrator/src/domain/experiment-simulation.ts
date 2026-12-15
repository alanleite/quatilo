import { capabilityRequests } from "@quatilo/contracts";

type LegacyConfiguration = Readonly<{
  experiment: string;
  operationId: string;
  variants: readonly string[];
  observedAt: string;
}>;

type SplitConfiguration = LegacyConfiguration &
  Readonly<{
    allocations: readonly number[];
    flag: string;
    treatment: string;
  }>;

type EndOperation = Readonly<{
  kind: "end";
  experiment: string;
  operationId: string;
  observedAt: string;
  state: "ended" | "unknown";
}>;

export type ExperimentOperation =
  | LegacyConfiguration
  | SplitConfiguration
  | EndOperation;

export type ExperimentSimulation = Readonly<{
  operations: readonly ExperimentOperation[];
}>;

export type ExperimentRequest =
  | Readonly<{
      operation: "configure";
      experiment: string;
      operationId: string;
      variants: readonly string[];
    }>
  | Readonly<{
      operation: "configureSplit";
      experiment: string;
      operationId: string;
      variants: readonly string[];
      allocations: readonly number[];
      flag: string;
      treatment: string;
    }>
  | Readonly<{
      operation: "observeSplit";
      experiment: string;
      operationId: string;
      variants: readonly string[];
      allocations: readonly number[];
      flag: string;
      treatment: string;
    }>
  | Readonly<{
      operation: "observe";
      experiment: string;
      operationId: string;
    }>
  | Readonly<{
      operation: "end";
      experiment: string;
      operationId: string;
    }>
  | Readonly<{
      operation: "observeEnd";
      experiment: string;
      operationId: string;
    }>
  | Readonly<{
      operation: "assign";
      experiment: string;
      subject: string;
      variants: readonly string[];
    }>
  | Readonly<{
      operation: "assignSplit";
      experiment: string;
      subject: string;
    }>;

function bucket(value: unknown): number {
  return JSON.stringify(value)
    .split("")
    .reduce(
      (hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0,
      2166136261,
    );
}

function response(operation: ExperimentOperation, now: string) {
  if ("kind" in operation) {
    const { kind: _, ...data } = operation;
    return { ...data, observedAt: now };
  }
  return { ...operation, state: "applied", observedAt: now };
}

export function simulateExperiment(
  state: ExperimentSimulation,
  request: ExperimentRequest,
  now: string,
): Readonly<{ state: ExperimentSimulation; data: unknown }> | null {
  const { operation, ...data } = request;
  const schemas: Record<
    string,
    { safeParse: (value: unknown) => { success: boolean } }
  > = capabilityRequests.experiments;
  if (!schemas[operation]?.safeParse(data).success) return null;
  const operations = state.operations.filter(
    (item) => item.experiment === request.experiment,
  );
  const current = operations.at(-1);
  if (
    request.operation === "observe" ||
    request.operation === "observeSplit" ||
    request.operation === "observeEnd"
  ) {
    const existing = operations.find(
      (item) => item.operationId === request.operationId,
    );
    if (request.operation !== "observe" && existing !== current) return null;
    if (request.operation === "observeSplit") {
      if (
        !existing ||
        !("allocations" in existing) ||
        JSON.stringify(existing.variants) !==
          JSON.stringify(request.variants) ||
        JSON.stringify(existing.allocations) !==
          JSON.stringify(request.allocations) ||
        existing.flag !== request.flag ||
        existing.treatment !== request.treatment
      )
        return null;
    }
    if (
      request.operation === "observeEnd" &&
      (!existing || !("kind" in existing))
    )
      return null;
    return existing ? { state, data: response(existing, now) } : null;
  }
  if (
    request.operation === "configure" ||
    request.operation === "configureSplit"
  ) {
    const existing = state.operations.find(
      (item) => item.operationId === request.operationId,
    );
    if (existing) {
      if (
        "kind" in existing ||
        (request.operation === "configureSplit" && existing !== current)
      )
        return null;
      const { observedAt: _, ...saved } = existing;
      if (
        saved.experiment !== request.experiment ||
        JSON.stringify(saved.variants) !== JSON.stringify(request.variants) ||
        "allocations" in saved !== (request.operation === "configureSplit") ||
        (request.operation === "configureSplit" &&
          (!("allocations" in saved) ||
            JSON.stringify(saved.allocations) !==
              JSON.stringify(request.allocations) ||
            saved.flag !== request.flag ||
            saved.treatment !== request.treatment))
      )
        return null;
      return { state, data: response(existing, now) };
    }
    if (current) {
      if ("kind" in current) {
        if (current.state !== "ended") return null;
      } else if (
        "allocations" in current ||
        request.operation === "configureSplit"
      ) {
        if (
          !("allocations" in current) ||
          request.operation !== "configureSplit" ||
          JSON.stringify(current.variants) !==
            JSON.stringify(request.variants) ||
          JSON.stringify(current.allocations) !==
            JSON.stringify(request.allocations) ||
          current.flag !== request.flag ||
          current.treatment !== request.treatment
        )
          return null;
      }
    }
    const { operation: _, ...configuration } = request;
    const saved = { ...configuration, observedAt: now };
    return {
      state: { operations: [...state.operations, saved] },
      data: response(saved, now),
    };
  }
  if (request.operation === "end") {
    const existing = state.operations.find(
      (item) => item.operationId === request.operationId,
    );
    if (existing) {
      return "kind" in existing && existing === current
        ? { state, data: response(existing, now) }
        : null;
    }
    if (!current) return null;
    const saved: EndOperation = {
      kind: "end",
      experiment: request.experiment,
      operationId: request.operationId,
      state:
        !("kind" in current) || current.state === "ended" ? "ended" : "unknown",
      observedAt: now,
    };
    return {
      state: { operations: [...state.operations, saved] },
      data: response(saved, now),
    };
  }
  if (!current || "kind" in current) return null;
  if (request.operation === "assignSplit") {
    if (!("allocations" in current)) return null;
    const allocation = current.allocations[0];
    if (allocation === undefined) return null;
    const variant =
      bucket([request.experiment, request.subject]) % 100 < allocation
        ? current.variants[0]
        : current.variants[1];
    return {
      state,
      data: { ...response(current, now), subject: request.subject, variant },
    };
  }
  if (
    "allocations" in current ||
    JSON.stringify(current.variants) !== JSON.stringify(request.variants)
  )
    return null;
  const hash = bucket([request.experiment, request.subject, request.variants]);
  return {
    state,
    data: {
      experiment: request.experiment,
      subject: request.subject,
      variants: request.variants,
      variant: request.variants[hash % request.variants.length],
      state: "applied",
      observedAt: now,
    },
  };
}
