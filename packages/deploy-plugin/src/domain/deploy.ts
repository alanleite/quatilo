export type Target = Readonly<{
  service: string;
  environment: string;
  version: string;
  operationId: string;
}>;

export type Action = Readonly<{
  operation: "deploy" | "rollback";
  target: Target;
}>;

export type State = readonly Action[];

export function sameTarget(a: Target, b: Target): boolean {
  return (
    a.operationId === b.operationId &&
    a.service === b.service &&
    a.environment === b.environment &&
    a.version === b.version
  );
}

export function decide(
  state: State,
  operation: "deploy" | "rollback" | "observe",
  target: Target,
): Readonly<{ state: State; outcome: "applied" | "unknown" | "conflict" }> {
  const existing = state.find(
    (item) => item.target.operationId === target.operationId,
  );
  if (operation === "observe") {
    return {
      state,
      outcome:
        existing && sameTarget(existing.target, target) ? "applied" : "unknown",
    };
  }
  if (existing) {
    return {
      state,
      outcome:
        existing.operation === operation && sameTarget(existing.target, target)
          ? "applied"
          : "conflict",
    };
  }
  return { state: [...state, { operation, target }], outcome: "applied" };
}
