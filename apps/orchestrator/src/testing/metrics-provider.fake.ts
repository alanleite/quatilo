import type { PluginInvocation } from "../domain/capability-plugins.ts";
import { observeMetric } from "../domain/metrics-scenario.ts";

export function createMetricsFake(scenario: unknown) {
  return async (request: PluginInvocation) => {
    const data = observeMetric(scenario, request.data, request.operation);
    if (data === null) throw new Error("observation unavailable");
    return {
      capability: request.capability,
      version: 1,
      operation: request.operation,
      data,
    };
  };
}
