import { capabilityRequests, providerEnvelope } from "@quatilo/contracts";

type Identity = Readonly<{
  flag: string;
  environment: string;
}>;
type Base = Identity &
  Readonly<{
    operationId: string;
  }>;
export type Operation = Base &
  (
    | Readonly<{
        percentage: number;
      }>
    | Readonly<{ experiment: string; variant: string }>
  );
export type State = readonly Operation[];

export function transition(
  state: State,
  raw: unknown,
  observedAt: string,
  inventory?: readonly Identity[],
) {
  const envelope = providerEnvelope.parse(raw);
  if (envelope.capability !== "flags") throw new Error("wrong capability");
  if (envelope.operation === "manifest")
    return { response: { ...envelope, data: null }, state };
  if (
    envelope.operation !== "set" &&
    envelope.operation !== "observe" &&
    envelope.operation !== "exists" &&
    envelope.operation !== "setTarget" &&
    envelope.operation !== "observeTarget"
  )
    throw new Error("wrong operation");
  const data = capabilityRequests.flags[envelope.operation].parse(
    envelope.data,
  );
  if (envelope.operation === "exists") {
    return {
      state,
      response: {
        ...envelope,
        data: {
          ...data,
          existence:
            inventory === undefined
              ? "unknown"
              : inventory.some(
                    (item) =>
                      item.flag === data.flag &&
                      item.environment === data.environment,
                  )
                ? "present"
                : "absent",
          observedAt,
        },
      },
    };
  }
  if (!("operationId" in data)) throw new Error("missing operation ID");
  const prior = state.find((item) => item.operationId === data.operationId);
  const current = state
    .toReversed()
    .find(
      (item) =>
        item.flag === data.flag && item.environment === data.environment,
    );
  const matches =
    prior?.flag === data.flag && prior.environment === data.environment;
  const targeted =
    envelope.operation === "setTarget" ||
    envelope.operation === "observeTarget";
  const priorTarget = prior && "experiment" in prior ? prior : undefined;
  const priorLegacy = prior && "percentage" in prior ? prior : undefined;
  const same =
    matches &&
    (targeted
      ? !!priorTarget &&
        (!("experiment" in data) ||
          ("variant" in data &&
            priorTarget.experiment === data.experiment &&
            priorTarget.variant === data.variant))
      : !!priorLegacy &&
        (!("percentage" in data) ||
          priorLegacy.percentage === data.percentage));
  const setting =
    envelope.operation === "set" || envelope.operation === "setTarget";
  const applied = prior
    ? same && current?.operationId === prior.operationId
    : setting;
  const next = !prior && setting ? [...state, data as Operation] : state;
  return {
    state: next,
    response: {
      ...envelope,
      data: {
        flag: data.flag,
        environment: data.environment,
        operationId: data.operationId,
        ...(targeted
          ? {
              experiment:
                "experiment" in data
                  ? data.experiment
                  : (priorTarget?.experiment ?? "unknown"),
              variant:
                "variant" in data
                  ? data.variant
                  : (priorTarget?.variant ?? "unknown"),
            }
          : {
              percentage:
                priorLegacy?.percentage ??
                ("percentage" in data ? data.percentage : 0),
            }),
        state: applied ? "applied" : "unknown",
        observedAt,
      },
    },
  };
}
