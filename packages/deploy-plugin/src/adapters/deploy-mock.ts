import type { DeployStore } from "../ports.ts";

type MockRequest = Parameters<DeployStore["apply"]>;

export function createMockDeployService(
  service: (...request: MockRequest) => Promise<unknown>,
): DeployStore {
  return {
    async apply(operation, target) {
      const response = await service(operation, target);
      if (
        response !== "applied" &&
        response !== "unknown" &&
        response !== "conflict"
      )
        throw new Error("invalid mock service response");
      return response;
    },
  };
}
