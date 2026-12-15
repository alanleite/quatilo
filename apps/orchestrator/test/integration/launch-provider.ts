import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

type Envelope = Readonly<{
  capability: string;
  operation: string;
  data: Record<string, unknown>;
}>;

const workspace = join(import.meta.dir, "../..");
const journal = join(workspace, "launch-test-effects.jsonl");

export default function simulate(request: Envelope) {
  const { capability, operation, data } = request;
  if (operation === "manifest") return request;
  const observedAt = readFileSync(join(workspace, "launch-test-clock"), "utf8");
  const mode = readFileSync(join(workspace, "launch-test-readings"), "utf8");
  if (operation === "exists")
    return {
      ...request,
      data: {
        ...data,
        observedAt,
        existence: data.flag === "absent" ? "absent" : "present",
      },
    };
  if (operation === "observeEvidence") {
    const { minimumSample: _minimumSample, rules, ...identity } = data;
    return {
      ...request,
      data: {
        ...identity,
        observedAt,
        source: "synthetic",
        value:
          mode === "breach" && identity.variant === "treatment"
            ? 3
            : mode === "late-promotion-service-breach" && !identity.variant
              ? 10
              : 0,
        sampleCount: mode === "missing" ? 0 : 100,
        anomalies: (rules as string[]).map((rule) => ({
          rule,
          state: "clear",
        })),
      },
    };
  }
  if (operation === "observeResults") {
    const {
      minimumSample: _minimumSample,
      rules,
      variants,
      ...identity
    } = data;
    return {
      ...request,
      data: {
        ...identity,
        variants,
        observedAt,
        source: "synthetic",
        groups: (variants as string[]).map((variant, index) => ({
          variant,
          value: index === 0 ? 0 : 3,
          sampleCount:
            mode === "missing-product" && index === 1
              ? 0
              : (mode === "revised-product" || mode === "late-promotion") &&
                  index === 1
                ? 101
                : 100,
          anomalies: (rules as string[]).map((rule) => ({
            rule,
            state: "clear",
          })),
        })),
      },
    };
  }
  const prior = readFileSync(journal, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Envelope)
    .find(
      (effect) =>
        effect.capability === capability &&
        effect.data.operationId === data.operationId,
    );
  if (operation.startsWith("observe"))
    return {
      ...request,
      data: {
        ...(prior?.data ?? data),
        observedAt,
        state:
          prior?.data.state === "pending"
            ? mode === "late-target" || mode.startsWith("late-promotion")
              ? "unknown"
              : "applied"
            : (prior?.data.state ?? "unknown"),
      },
    };
  const result =
    capability === "alerts"
      ? { alertId: data.alertId, operationId: data.operationId }
      : data;
  const effect = {
    ...request,
    data: {
      ...result,
      state:
        operation === "end"
          ? "ended"
          : operation === "send"
            ? "sent"
            : (operation === "setTarget" && mode === "late-target") ||
                (operation === "set" &&
                  data.percentage === 100 &&
                  mode === "late-promotion")
              ? "pending"
              : "applied",
    },
  };
  if (!prior) appendFileSync(journal, `${JSON.stringify(effect)}\n`);
  if (
    !prior &&
    operation === "set" &&
    data.percentage === 0 &&
    mode === "breach"
  )
    return {
      ...request,
      data: { ...effect.data, state: "unknown", observedAt },
    };
  return { ...request, data: { ...(prior?.data ?? effect.data), observedAt } };
}
