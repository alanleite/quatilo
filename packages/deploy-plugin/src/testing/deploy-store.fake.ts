import { decide, type State } from "../domain/deploy.ts";
import type { DeployStore } from "../ports.ts";

export function createFakeDeployStore(): DeployStore {
  let state: State = [];
  return {
    async apply(operation, target) {
      const result = decide(state, operation, target);
      state = result.state;
      return result.outcome;
    },
  };
}
