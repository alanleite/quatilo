import {
  type Capability,
  capability,
  capabilityRequests,
} from "@quatilo/contracts";
import {
  interpretPlugin,
  type PluginInvocation,
  pluginFailure,
} from "../domain/capability-plugins.ts";
import { canConfigureExperiment } from "../domain/experiment-guard.ts";
import type { CapabilityPlugins, Clock } from "../ports.ts";

export function createFakeCapabilityPlugins(
  handlers: Partial<
    Record<Capability, (request: PluginInvocation) => Promise<unknown>>
  > = {},
  clock: Clock = { now: () => new Date().toISOString() },
): CapabilityPlugins {
  const generation = crypto.randomUUID();
  const configured = Object.entries(handlers);
  let invalid = false;
  const current = () => {
    const entries = Object.entries(handlers);
    invalid ||=
      entries.length !== configured.length ||
      configured.some(
        ([name, handler]) => handlers[name as Capability] !== handler,
      );
    return invalid ? null : generation;
  };
  return {
    generation: async () => current(),
    invoke: async (request) => {
      if (!current()) return pluginFailure("stale", false);
      if (
        !capability.safeParse(request.capability).success ||
        typeof request.operation !== "string" ||
        !Number.isFinite(request.maxAgeMs) ||
        request.maxAgeMs < 0 ||
        !Number.isFinite(Date.parse(request.now))
      )
        return pluginFailure("invalid-request", false);
      const handler = handlers[request.capability];
      if (!handler) return pluginFailure("not-configured", false);
      const schemas: Record<
        string,
        { safeParse: (data: unknown) => { success: boolean } }
      > = capabilityRequests[request.capability];
      if (
        !Object.hasOwn(schemas, request.operation) ||
        !schemas[request.operation]?.safeParse(request.data).success
      )
        return pluginFailure("invalid-request", false);
      if (
        request.capability === "experiments" &&
        (request.operation === "configure" ||
          request.operation === "configureSplit") &&
        !canConfigureExperiment(
          request.experimentHistory ?? { kind: "unknown" },
          (request.data as { experiment: string }).experiment,
        )
      )
        return pluginFailure("unknown", false);
      const effect = [
        "deploy",
        "rollback",
        "set",
        "configure",
        "configureSplit",
        "setTarget",
        "end",
        "send",
      ].includes(request.operation);
      try {
        const answer = await handler(request);
        if (!current()) return pluginFailure("stale", effect);
        return interpretPlugin(
          { ...request, now: clock.now() },
          answer,
          effect,
        );
      } catch {
        return pluginFailure("failed", effect);
      }
    },
  };
}
