import type { ExperimentSimulator } from "../ports.ts";
import { createDiskExperimentSimulator } from "./experiment-simulator.ts";

export function createExperimentServiceMock(
  directory: string,
): ExperimentSimulator {
  const service = createDiskExperimentSimulator(directory);
  return {
    async invoke(request, now) {
      const input = JSON.parse(JSON.stringify({ request, now }));
      const response = await service.invoke(input.request, input.now);
      return JSON.parse(JSON.stringify(response));
    },
  };
}
