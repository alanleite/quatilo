import {
  simulateExperiment,
  type ExperimentSimulation,
} from "../domain/experiment-simulation.ts";
import type { ExperimentSimulator } from "../ports.ts";

export function createFakeExperimentSimulator(): ExperimentSimulator {
  let state: ExperimentSimulation = { operations: [] };
  return {
    async invoke(request, now) {
      const result = simulateExperiment(state, request, now);
      if (!result) return null;
      state = result.state;
      return result.data;
    },
  };
}
