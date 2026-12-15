import { capabilityRequests, providerEnvelope } from "@quatilo/contracts";

type Identity = Readonly<{
  flag: string;
  environment: string;
}>;
type Change = Identity &
  Readonly<{
    operationId: string;
  }> &
  (
    | Readonly<{
        percentage: number;
      }>
    | Readonly<{ experiment: string; variant: string }>
  );

export function serviceRequest(
  changes: readonly Change[],
  raw: unknown,
  observedAt: string,
  inventory?: readonly Identity[],
) {
  const request = providerEnvelope.parse(raw);
  if (request.capability !== "flags") throw new Error("wrong capability");
  if (request.operation === "manifest")
    return { changes, response: { ...request, data: null } };
  if (
    request.operation !== "set" &&
    request.operation !== "observe" &&
    request.operation !== "exists" &&
    request.operation !== "setTarget" &&
    request.operation !== "observeTarget"
  )
    throw new Error("wrong operation");
  const input = capabilityRequests.flags[request.operation].parse(request.data);
  if (request.operation === "exists") {
    return {
      changes,
      response: {
        ...request,
        data: {
          ...input,
          existence:
            inventory === undefined
              ? "unknown"
              : inventory.some(
                    (item) =>
                      item.flag === input.flag &&
                      item.environment === input.environment,
                  )
                ? "present"
                : "absent",
          observedAt,
        },
      },
    };
  }
  if (!("operationId" in input)) throw new Error("missing operation ID");
  const original = changes.find(
    (change) => change.operationId === input.operationId,
  );
  const latest = changes.findLast(
    (change) =>
      change.flag === input.flag && change.environment === input.environment,
  );
  const targeted =
    request.operation === "setTarget" || request.operation === "observeTarget";
  const priorTarget =
    original && "experiment" in original ? original : undefined;
  const priorLegacy =
    original && "percentage" in original ? original : undefined;
  const valid =
    original?.flag === input.flag &&
    original.environment === input.environment &&
    (targeted
      ? !!priorTarget &&
        (!("experiment" in input) ||
          ("variant" in input &&
            priorTarget.experiment === input.experiment &&
            priorTarget.variant === input.variant))
      : !!priorLegacy &&
        (!("percentage" in input) ||
          priorLegacy.percentage === input.percentage));
  const setting =
    request.operation === "set" || request.operation === "setTarget";
  const applied = original
    ? valid && latest?.operationId === original.operationId
    : setting;
  const next = !original && setting ? [...changes, input as Change] : changes;
  return {
    changes: next,
    response: {
      ...request,
      data: {
        flag: input.flag,
        environment: input.environment,
        operationId: input.operationId,
        ...(targeted
          ? {
              experiment:
                "experiment" in input
                  ? input.experiment
                  : (priorTarget?.experiment ?? "unknown"),
              variant:
                "variant" in input
                  ? input.variant
                  : (priorTarget?.variant ?? "unknown"),
            }
          : {
              percentage:
                priorLegacy?.percentage ??
                ("percentage" in input ? input.percentage : 0),
            }),
        state: applied ? "applied" : "unknown",
        observedAt,
      },
    },
  };
}
