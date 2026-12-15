import type { UnitState } from "../domain/lifecycle.ts";
import type { ServiceManager } from "../ports.ts";

export function createFakeServiceManager() {
  const states = new Map<string, UnitState>();
  const removed: string[] = [];
  const fails = new Set<string>();
  const manager: ServiceManager = {
    state: async (unit) => states.get(unit.name) ?? { kind: "missing" },
    async remove(unit, _digest, mustBeStopped) {
      if (fails.has(unit.name)) return false;
      const kind = states.get(unit.name)?.kind ?? "missing";
      if (kind === "unknown") return false;
      if (mustBeStopped && !["stopped", "failed", "missing"].includes(kind))
        return false;
      removed.push(unit.name);
      states.delete(unit.name);
      return true;
    },
  };
  return { manager, states, removed, fails };
}
