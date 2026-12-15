import type { Target } from "../domain/deploy.ts";
import type { DeployStore } from "../ports.ts";

type Request = Readonly<{
  capability: "deploy";
  version: 1;
  operation: "manifest" | "deploy" | "rollback" | "observe";
  data: Target;
}>;

export function createDeploy(
  store: DeployStore,
  clock: { readonly now: () => string },
) {
  return async (request: Request) => {
    if (request.operation === "manifest") return { ...request, data: null };
    const outcome = await store.apply(request.operation, request.data);
    if (outcome === "conflict") throw new Error("conflicting operation");
    return {
      ...request,
      data: { ...request.data, state: outcome, observedAt: clock.now() },
    };
  };
}
